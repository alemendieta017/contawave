import { Injectable } from '@nestjs/common';
import {
  getNextPayableLoanInstallment,
  LOAN_PRINCIPAL_TOLERANCE,
  LoanDto,
  PayLoanInstallmentRequest,
  PayLoanInstallmentRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import {
  MultiEntryItem,
  SystemAccountService,
} from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  calculateLoanInstallmentDerived,
  DerivedLoanInstallmentResult,
  roundMoney,
} from '../../domain/calculators/loan-calculator';
import {
  Loan,
  LoanChargeColumn,
  LoanInstallment,
  LoanPaymentAllocation,
} from '../../domain/models/loan.model';
import { LoanRepository } from '../../domain/repositories/loan.repository';
import {
  validateExpenseLoanAccount,
  validateLiquidLoanAccount,
} from '../helpers/loan-account-validator.helper';
import { GetLoansUseCase } from './get-loans.use-case';

interface DerivedInstallmentItem {
  id: string;
  installmentNumber: number;
  dueDate: string;
  entity: LoanInstallment;
  derived: DerivedLoanInstallmentResult;
}

@Injectable()
export class PayLoanInstallmentUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly loanRepository: LoanRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getLoansUseCase: GetLoansUseCase,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    installmentId: string,
    dto: PayLoanInstallmentRequest,
  ): Promise<LoanDto> {
    const parsed = PayLoanInstallmentRequestSchema.parse(dto);

    const loanId = await this.txManager.runInTransaction(
      async () => {
        const installment = await this.loanRepository.findInstallmentWithLoan(installmentId);
        if (!installment || installment.loan?.userId !== userId) {
          throw new EntityNotFoundException(`Cuota con ID ${installmentId} no encontrada`);
        }

        const loan = installment.loan;
        const chargeColumns = loan.chargeColumns || [];
        const loadedInstallments = await this.loanRepository.findInstallmentsByLoanId(loan.id);
        const allInstallments = loadedInstallments.length > 0 ? loadedInstallments : [installment];

        const derivedWithInstallment = allInstallments.map((inst) => ({
          id: inst.id,
          installmentNumber: inst.installmentNumber,
          dueDate: String(inst.dueDate),
          entity: inst,
          derived: calculateLoanInstallmentDerived(inst, chargeColumns),
        }));

        const targetItem = this.validatePayableTarget(
          installment,
          chargeColumns,
          derivedWithInstallment,
        );
        const allocatedPrincipal = roundMoney(parsed.allocatedPrincipal);

        if (allocatedPrincipal > targetItem.derived.pendingPrincipal + LOAN_PRINCIPAL_TOLERANCE) {
          throw new DomainValidationException(
            'El capital pagado no puede superar el capital pendiente de la cuota. Para adelantar capital o cancelar el préstamo antes de tiempo, usá «Adelantar / Cancelar».',
          );
        }

        const paymentAccount = await validateLiquidLoanAccount(
          this.accountRepository,
          userId,
          parsed.paymentAccountId,
          'Cuenta de pago',
        );

        const rateToBase = await this.userCurrencyService.getRateToBase(userId, loan.currencyId);
        const { entries, liabilityBase, allocatedChargesJson, extraChargesJson } =
          await this.buildPaymentEntries(
            userId,
            loan,
            chargeColumns,
            parsed,
            allocatedPrincipal,
            rateToBase,
          );

        const totalBankCreditBase = roundMoney(entries.reduce((sum, e) => sum + e.amountBase, 0));
        if (totalBankCreditBase <= 0 || entries.length === 0) {
          throw new DomainValidationException('El monto total del pago debe ser mayor a 0');
        }

        entries.push({
          accountId: paymentAccount.id!,
          entryType: 'CREDIT',
          amountBase: totalBankCreditBase,
        });

        const txDesc = `[Préstamo] Pago cuota #${installment.installmentNumber} · ${loan.name}`;
        const posted = await this.systemAccountService.postMultiEntry(userId, {
          accountingDate: parsed.paidAt,
          description: txDesc,
          entries,
          originModule: 'LOAN',
          originEntityId: loan.id,
        });

        const principalEntry =
          liabilityBase > 0
            ? posted.entries.find(
                (e) => e.accountId === loan.liabilityAccountId && e.entryType === 'DEBIT',
              ) || null
            : null;

        const savedAllocation = await this.loanRepository.createPaymentAllocation({
          installmentId: installment.id,
          transactionId: posted.transaction.id!,
          principalJournalEntryId: principalEntry?.id ?? null,
          allocatedPrincipal,
          allocatedChargesJson,
          extraChargesJson,
          principalAdjustmentsJson: [],
          paidAt: parsed.paidAt,
        });

        await this.syncLoanStatusAfterPayment(
          userId,
          loan,
          derivedWithInstallment,
          installment.id,
          savedAllocation,
          chargeColumns,
        );

        return loan.id;
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getLoansUseCase.getById(userId, loanId);
  }

  private validatePayableTarget(
    installment: LoanInstallment,
    chargeColumns: LoanChargeColumn[],
    derivedWithInstallment: DerivedInstallmentItem[],
  ): DerivedInstallmentItem {
    const targetItem = derivedWithInstallment.find((item) => item.id === installment.id) || {
      id: installment.id,
      installmentNumber: installment.installmentNumber,
      dueDate: String(installment.dueDate),
      entity: installment,
      derived: calculateLoanInstallmentDerived(installment, chargeColumns),
    };

    if (targetItem.derived.status === 'PAID') {
      throw new DomainValidationException('Esta cuota ya fue pagada en su totalidad');
    }

    // Regla FIFO estricta: solo se puede pagar la próxima cuota exigible más antigua
    const nextPayable = getNextPayableLoanInstallment(
      derivedWithInstallment.map((item) => ({
        id: item.id,
        dueDate: item.dueDate,
        installmentNumber: item.installmentNumber,
        status: item.derived.status,
      })),
    );
    if (nextPayable && nextPayable.id !== installment.id) {
      throw new DomainValidationException(
        `Solo podés pagar la próxima cuota exigible (#${nextPayable.installmentNumber}). Para adelantos de capital usá "Editar préstamo".`,
      );
    }

    return targetItem;
  }

  private async buildPaymentEntries(
    userId: string,
    loan: Loan,
    chargeColumns: LoanChargeColumn[],
    parsed: PayLoanInstallmentRequest,
    allocatedPrincipal: number,
    rateToBase: number,
  ): Promise<{
    entries: MultiEntryItem[];
    liabilityBase: number;
    allocatedChargesJson: Record<string, number>;
    extraChargesJson: Array<{ label: string; expenseAccountId: string; amount: number }>;
  }> {
    const entries: MultiEntryItem[] = [];
    const liabilityBase = roundMoney(allocatedPrincipal * rateToBase);
    if (liabilityBase > 0) {
      entries.push({
        accountId: loan.liabilityAccountId,
        entryType: 'DEBIT',
        amountBase: liabilityBase,
      });
    }

    const allocatedChargesJson = this.appendScheduledChargeEntries(
      entries,
      chargeColumns,
      parsed.allocatedCharges,
      rateToBase,
    );
    const extraChargesJson = await this.appendExtraChargeEntries(
      userId,
      entries,
      parsed.extraCharges,
      rateToBase,
    );

    return { entries, liabilityBase, allocatedChargesJson, extraChargesJson };
  }

  private appendScheduledChargeEntries(
    entries: MultiEntryItem[],
    chargeColumns: LoanChargeColumn[],
    allocatedCharges: Record<string, number> | undefined,
    rateToBase: number,
  ): Record<string, number> {
    const colById = new Map(chargeColumns.map((c) => [c.id, c]));
    const allocatedChargesJson: Record<string, number> = {};

    for (const [colId, rawVal] of Object.entries(allocatedCharges || {})) {
      const val = roundMoney(Number(rawVal || 0));
      if (val <= 0) continue;
      const col = colById.get(colId);
      if (!col) {
        throw new DomainValidationException(`Columna de cargo desconocida: ${colId}`);
      }
      allocatedChargesJson[colId] = val;
      const chargeBase = roundMoney(val * rateToBase);
      if (chargeBase > 0) {
        entries.push({
          accountId: col.expenseAccountId,
          entryType: 'DEBIT',
          amountBase: chargeBase,
        });
      }
    }

    return allocatedChargesJson;
  }

  private async appendExtraChargeEntries(
    userId: string,
    entries: MultiEntryItem[],
    extraCharges: PayLoanInstallmentRequest['extraCharges'],
    rateToBase: number,
  ): Promise<Array<{ label: string; expenseAccountId: string; amount: number }>> {
    const extraChargesJson: Array<{ label: string; expenseAccountId: string; amount: number }> = [];

    for (const extra of extraCharges || []) {
      const val = roundMoney(Number(extra.amount || 0));
      if (val <= 0) continue;
      const expAcc = await validateExpenseLoanAccount(
        this.accountRepository,
        userId,
        extra.expenseAccountId,
      );
      extraChargesJson.push({
        label: extra.label.trim(),
        expenseAccountId: expAcc.id!,
        amount: val,
      });
      const extraBase = roundMoney(val * rateToBase);
      if (extraBase > 0) {
        entries.push({
          accountId: expAcc.id!,
          entryType: 'DEBIT',
          amountBase: extraBase,
        });
      }
    }

    return extraChargesJson;
  }

  private async syncLoanStatusAfterPayment(
    userId: string,
    loan: Loan,
    derivedWithInstallment: DerivedInstallmentItem[],
    paidInstallmentId: string,
    savedAllocation: LoanPaymentAllocation,
    chargeColumns: LoanChargeColumn[],
  ): Promise<void> {
    let totalPendingPrincipal = 0;
    for (const item of derivedWithInstallment) {
      const inst = item.entity;
      const allocs = [...(inst.allocations || [])];
      if (inst.id === paidInstallmentId && !allocs.some((a) => a.id === savedAllocation.id)) {
        allocs.push(savedAllocation);
      }
      const instDerived = calculateLoanInstallmentDerived(
        { ...inst, allocations: allocs },
        chargeColumns,
      );
      totalPendingPrincipal += instDerived.pendingPrincipal;
    }

    const nextStatus = roundMoney(totalPendingPrincipal) <= 0.0001 ? 'SETTLED' : 'ACTIVE';
    if (loan.status !== nextStatus) {
      await this.loanRepository.updateLoan(loan.id, userId, { status: nextStatus });
    }
  }
}
