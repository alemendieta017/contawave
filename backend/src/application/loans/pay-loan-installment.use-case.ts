import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  getNextPayableLoanInstallment,
  LOAN_PRINCIPAL_TOLERANCE,
  LoanDto,
  PayLoanInstallmentRequest,
  PayLoanInstallmentRequestSchema,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { LoanEntity } from '../../infrastructure/database/entities/loan.entity';
import { LoanInstallmentEntity } from '../../infrastructure/database/entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from '../../infrastructure/database/entities/loan-payment-allocation.entity';
import { calculateLoanInstallmentDerived, roundMoney } from '../../domain/loans/loan-calculator';
import { MultiEntryItem, SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { isControlAccount } from '../ledger/transaction-guards';
import { GetLoansUseCase } from './get-loans.use-case';

@Injectable()
export class PayLoanInstallmentUseCase {
  constructor(
    private readonly dataSource: DataSource,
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

    const loanId = await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const installment = await em.findOne(LoanInstallmentEntity, {
        where: { id: installmentId },
        relations: [
          'loan',
          'loan.currency',
          'loan.chargeColumns',
          'allocations',
          'allocations.transaction',
        ],
      });

      if (!installment || installment.loan?.userId !== userId) {
        throw new NotFoundException(`Cuota con ID ${installmentId} no encontrada`);
      }

      const loan = installment.loan;
      const chargeColumns = loan.chargeColumns || [];
      const allInstallments = (await em.find(LoanInstallmentEntity, {
        where: { loanId: loan.id },
        relations: ['allocations', 'allocations.transaction'],
      })) || [installment];

      const derivedWithEntity = allInstallments.map((inst) => ({
        id: inst.id,
        installmentNumber: inst.installmentNumber,
        dueDate: String(inst.dueDate),
        entity: inst,
        derived: calculateLoanInstallmentDerived(inst, chargeColumns),
      }));

      const targetItem = derivedWithEntity.find((item) => item.id === installment.id) || {
        id: installment.id,
        installmentNumber: installment.installmentNumber,
        dueDate: String(installment.dueDate),
        entity: installment,
        derived: calculateLoanInstallmentDerived(installment, chargeColumns),
      };

      const derived = targetItem.derived;
      if (derived.status === 'PAID') {
        throw new BadRequestException('Esta cuota ya fue pagada en su totalidad');
      }

      // Regla FIFO estricta: solo se puede pagar la próxima cuota exigible más antigua
      const nextPayable = getNextPayableLoanInstallment(
        derivedWithEntity.map((item) => ({
          id: item.id,
          dueDate: item.dueDate,
          installmentNumber: item.installmentNumber,
          status: item.derived.status,
        })),
      );
      if (nextPayable && nextPayable.id !== installment.id) {
        throw new BadRequestException(
          `Solo podés pagar la próxima cuota exigible (#${nextPayable.installmentNumber}). Para adelantos de capital usá "Editar préstamo".`,
        );
      }

      const allocatedPrincipal = roundMoney(parsed.allocatedPrincipal);

      if (allocatedPrincipal > derived.pendingPrincipal + LOAN_PRINCIPAL_TOLERANCE) {
        throw new BadRequestException(
          'El capital pagado no puede superar el capital pendiente de la cuota. Para adelantar capital o cancelar el préstamo antes de tiempo, usá «Adelantar / Cancelar».',
        );
      }

      const paymentAccount = await em.findOne(AccountEntity, {
        where: { id: parsed.paymentAccountId, userId },
      });
      if (!paymentAccount) {
        throw new NotFoundException('Cuenta de pago no encontrada');
      }
      if (paymentAccount.status === 'INACTIVE') {
        throw new BadRequestException(`La cuenta "${paymentAccount.name}" está inactiva`);
      }
      if (!paymentAccount.isCashOrBank || isControlAccount(paymentAccount)) {
        throw new BadRequestException(
          `La cuenta "${paymentAccount.name}" debe ser una cuenta líquida (efectivo o banco)`,
        );
      }

      const colById = new Map(chargeColumns.map((c) => [c.id, c]));
      const rateToBase = await this.userCurrencyService.getRateToBase(userId, loan.currencyId, em);

      const entries: MultiEntryItem[] = [];
      const allocatedChargesJson: Record<string, number> = {};
      const extraChargesJson: Array<{
        label: string;
        expenseAccountId: string;
        amount: number;
      }> = [];

      const liabilityBase = roundMoney(allocatedPrincipal * rateToBase);
      if (liabilityBase > 0) {
        entries.push({
          accountId: loan.liabilityAccountId,
          entryType: 'DEBIT',
          amountBase: liabilityBase,
        });
      }

      for (const [colId, rawVal] of Object.entries(parsed.allocatedCharges || {})) {
        const val = roundMoney(Number(rawVal || 0));
        if (val <= 0) continue;
        const col = colById.get(colId);
        if (!col) {
          throw new BadRequestException(`Columna de cargo desconocida: ${colId}`);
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

      for (const extra of parsed.extraCharges || []) {
        const val = roundMoney(Number(extra.amount || 0));
        if (val <= 0) continue;
        const expAcc = await em.findOne(AccountEntity, {
          where: { id: extra.expenseAccountId, userId },
        });
        if (!expAcc) {
          throw new NotFoundException(
            `Categoría de gasto con ID ${extra.expenseAccountId} no encontrada`,
          );
        }
        if (expAcc.status === 'INACTIVE') {
          throw new BadRequestException(`La categoría "${expAcc.name}" está inactiva`);
        }
        if (expAcc.type !== 'EXPENSE' || expAcc.isCashOrBank || isControlAccount(expAcc)) {
          throw new BadRequestException(
            `La cuenta "${expAcc.name}" debe ser una categoría de Gasto operable`,
          );
        }
        const trimmedLabel = extra.label.trim();
        extraChargesJson.push({
          label: trimmedLabel,
          expenseAccountId: expAcc.id,
          amount: val,
        });
        const extraBase = roundMoney(val * rateToBase);
        if (extraBase > 0) {
          entries.push({
            accountId: expAcc.id,
            entryType: 'DEBIT',
            amountBase: extraBase,
          });
        }
      }

      const totalBankCreditBase = roundMoney(entries.reduce((sum, e) => sum + e.amountBase, 0));

      if (totalBankCreditBase <= 0 || entries.length === 0) {
        throw new BadRequestException('El monto total del pago debe ser mayor a 0');
      }

      entries.push({
        accountId: paymentAccount.id,
        entryType: 'CREDIT',
        amountBase: totalBankCreditBase,
      });

      const txDesc = `[Préstamo] Pago cuota #${installment.installmentNumber} · ${loan.name}`;
      const posted = await this.systemAccountService.postMultiEntry(em, userId, {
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

      const savedAllocation = await em.save(
        LoanPaymentAllocationEntity,
        em.create(LoanPaymentAllocationEntity, {
          installmentId: installment.id,
          transactionId: posted.transaction.id,
          principalJournalEntryId: principalEntry ? principalEntry.id : null,
          allocatedPrincipal,
          allocatedChargesJson,
          extraChargesJson,
          principalAdjustmentsJson: [],
          paidAt: parsed.paidAt,
        }),
      );

      // Recalcular si todo el capital del préstamo quedó en 0 -> SETTLED
      let totalPendingPrincipal = 0;
      for (const item of derivedWithEntity) {
        const inst = item.entity;
        const allocs = [...(inst.allocations || [])];
        if (inst.id === installment.id && !allocs.some((a) => a.id === savedAllocation.id)) {
          allocs.push({ ...savedAllocation, transaction: posted.transaction });
        }
        const instDerived = calculateLoanInstallmentDerived(
          { ...inst, allocations: allocs },
          chargeColumns,
        );
        totalPendingPrincipal += instDerived.pendingPrincipal;
      }

      const nextStatus = roundMoney(totalPendingPrincipal) <= 0.0001 ? 'SETTLED' : 'ACTIVE';
      if (loan.status !== nextStatus) {
        loan.status = nextStatus;
        await em.save(LoanEntity, loan);
      }

      return loan.id;
    });

    return this.getLoansUseCase.getById(userId, loanId);
  }
}
