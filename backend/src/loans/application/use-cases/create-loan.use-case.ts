import { Injectable } from '@nestjs/common';
import { CreateLoanRequest, CreateLoanRequestSchema, LoanDto } from '@sistema-contable/shared';
import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { CurrencyRepository } from '../../../currencies/domain/repositories/currency.repository';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { roundMoney } from '../../domain/calculators/loan-calculator';
import { LoanRepository } from '../../domain/repositories/loan.repository';
import { GetLoansUseCase } from './get-loans.use-case';
import {
  validateExpenseLoanAccount,
  validateLiquidLoanAccount,
} from '../helpers/loan-account-validator.helper';

@Injectable()
export class CreateLoanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly loanRepository: LoanRepository,
    private readonly accountRepository: AccountRepository,
    private readonly currencyRepository: CurrencyRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getLoansUseCase: GetLoansUseCase,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private validateLiquidAccount(
    userId: string,
    accountId: string,
    label: string,
  ): Promise<Account> {
    return validateLiquidLoanAccount(this.accountRepository, userId, accountId, label);
  }

  private validateExpenseAccount(userId: string, accountId: string): Promise<Account> {
    return validateExpenseLoanAccount(this.accountRepository, userId, accountId);
  }

  private async resolveOpeningEntry(
    userId: string,
    openingMode: CreateLoanRequest['openingMode'],
    disbursementAccount: Account | null,
    skipDisbursementEntry: boolean | undefined,
    uniqueLiabilityName: string,
  ): Promise<{ counterpartAccountId: string; txDescription: string }> {
    if (openingMode === 'NEW' && disbursementAccount?.id) {
      return {
        counterpartAccountId: disbursementAccount.id,
        txDescription: `[Préstamo] Desembolso · ${uniqueLiabilityName}`,
      };
    }
    const capitalAccount = await this.systemAccountService.getOrCreateSystemAccount(
      userId,
      'CAPITAL',
    );
    const label =
      openingMode === 'NEW' && skipDisbursementEntry ? 'Apertura estimada' : 'Apertura de deuda';
    return {
      counterpartAccountId: capitalAccount.id,
      txDescription: `[Préstamo] ${label} · ${uniqueLiabilityName}`,
    };
  }

  async execute(userId: string, dto: CreateLoanRequest): Promise<LoanDto> {
    const parsed = CreateLoanRequestSchema.parse(dto);

    const createdLoanId = await this.txManager.runInTransaction(
      async () => {
        const currency = parsed.currencyId
          ? await this.currencyRepository.findById(parsed.currencyId)
          : await this.userCurrencyService.getUserBaseCurrency(userId);

        if (!currency) {
          throw new EntityNotFoundException('Moneda del préstamo no encontrada');
        }

        const rateToBase = await this.userCurrencyService.getRateToBase(userId, currency.id);
        const decimals = currency.decimalPlaces ?? 0;

        // Validar cuentas líquidas
        let disbursementAccount: Account | null = null;
        if (parsed.openingMode === 'NEW' && !parsed.skipDisbursementEntry) {
          disbursementAccount = await this.validateLiquidAccount(
            userId,
            parsed.disbursementAccountId!,
            'Cuenta de acreditación',
          );
        }

        const defaultPaymentId =
          parsed.defaultPaymentAccountId ||
          (parsed.openingMode === 'NEW' && !parsed.skipDisbursementEntry
            ? parsed.disbursementAccountId || null
            : null);

        if (defaultPaymentId) {
          await this.validateLiquidAccount(userId, defaultPaymentId, 'Cuenta de pago habitual');
        }

        // Validar categorías de gasto de todas las columnas configuradas
        for (const col of parsed.chargeColumns) {
          await this.validateExpenseAccount(userId, col.expenseAccountId);
        }

        const initialPrincipal = roundMoney(
          parsed.installments.reduce((sum, row) => sum + Number(row.principalAmount), 0),
          decimals,
        );
        if (initialPrincipal <= 0) {
          throw new DomainValidationException('El capital total del préstamo debe ser mayor a 0');
        }

        // Auto-crear cuenta de Pasivo dedicada con control de colisión de nombres
        const uniqueLiabilityName = await this.systemAccountService.resolveUniqueAccountName(
          userId,
          parsed.name,
        );

        const liabilityAccount = await this.accountRepository.save(
          new Account(
            undefined,
            userId,
            uniqueLiabilityName,
            'LIABILITY',
            currency.id,
            null,
            'ACTIVE',
            false,
            null,
            null,
            true,
            'LOAN',
          ),
        );

        const { counterpartAccountId, txDescription } = await this.resolveOpeningEntry(
          userId,
          parsed.openingMode,
          disbursementAccount,
          parsed.skipDisbursementEntry,
          uniqueLiabilityName,
        );

        const amountBase = roundMoney(initialPrincipal * rateToBase, 4);
        const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
          accountingDate: parsed.openingDate,
          description: txDescription,
          debitAccountId: counterpartAccountId,
          creditAccountId: liabilityAccount.id!,
          amountBase,
          originModule: 'LOAN',
        });

        const minInstNum = Math.min(...parsed.installments.map((i) => i.installmentNumber));
        const maxInstNum = Math.max(...parsed.installments.map((i) => i.installmentNumber));
        const startInstallmentNumber = parsed.startInstallmentNumber ?? minInstNum;
        const totalInstallmentsCount = Math.max(
          parsed.totalInstallmentsCount ?? maxInstNum,
          maxInstNum,
        );

        const loan = await this.loanRepository.createLoan({
          userId,
          name: parsed.name.trim(),
          currencyId: currency.id,
          initialPrincipal,
          annualRate: roundMoney(parsed.annualRate ?? 0, 4),
          isEstimated: Boolean(parsed.isEstimated || parsed.skipDisbursementEntry),
          calculatorMetaJson: parsed.calculatorMeta ?? null,
          openingDate: parsed.openingDate,
          startInstallmentNumber,
          totalInstallmentsCount,
          liabilityAccountId: liabilityAccount.id!,
          defaultPaymentAccountId: defaultPaymentId,
          initialTransactionId: transaction.id!,
          status: 'ACTIVE',
        });

        if (transaction.id) {
          await this.loanRepository.setTransactionOriginEntityId(transaction.id, loan.id);
        }

        const clientKeyToColId = new Map<string, string>();
        const sortedColumns = [...parsed.chargeColumns].sort(
          (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
        );
        for (let idx = 0; idx < sortedColumns.length; idx++) {
          const colInput = sortedColumns[idx];
          const savedCol = await this.loanRepository.saveChargeColumn({
            loanId: loan.id,
            name: colInput.name.trim(),
            expenseAccountId: colInput.expenseAccountId,
            isActive: colInput.isActive !== false,
            sortOrder: colInput.sortOrder ?? idx,
            chargeKind: colInput.chargeKind ?? 'fixed',
            ruleValue: roundMoney(colInput.ruleValue ?? 0, 4),
            includedInPayment: Boolean(colInput.includedInPayment),
          });
          clientKeyToColId.set(colInput.clientKey, savedCol.id);
        }

        const sortedRows = [...parsed.installments].sort(
          (a, b) => a.installmentNumber - b.installmentNumber,
        );
        const installmentInputs = sortedRows.map((row) => {
          const mappedCharges: Record<string, number> = {};
          for (const [key, val] of Object.entries(row.charges || {})) {
            const resolvedColId = clientKeyToColId.get(key);
            if (resolvedColId) {
              mappedCharges[resolvedColId] = roundMoney(Number(val || 0), decimals);
            }
          }
          return {
            loanId: loan.id,
            installmentNumber: row.installmentNumber,
            dueDate: row.dueDate,
            principalAmount: roundMoney(Number(row.principalAmount), decimals),
            chargesJson: mappedCharges,
            manualOverridesJson: Array.isArray(row.manualOverrides)
              ? row.manualOverrides.map((key) => clientKeyToColId.get(key) ?? key)
              : [],
          };
        });

        await this.loanRepository.saveInstallments(installmentInputs);

        return loan.id;
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getLoansUseCase.getById(userId, createdLoanId);
  }
}
