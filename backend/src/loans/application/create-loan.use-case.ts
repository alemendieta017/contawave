import { Injectable } from '@nestjs/common';
import { CreateLoanRequest, CreateLoanRequestSchema, LoanDto } from '@sistema-contable/shared';
import { Account } from '../../accounts/domain/account.model';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { CurrencyRepository } from '../../currencies/domain/repositories/currency.repository';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { isControlAccount } from '../../ledger/application/transaction-guards';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { roundMoney } from '../domain/loan-calculator';
import { LoanRepository } from '../domain/repositories/loan.repository';
import { GetLoansUseCase } from './get-loans.use-case';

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

  private async validateLiquidAccount(
    userId: string,
    accountId: string,
    label: string,
  ): Promise<Account> {
    const account = await this.accountRepository.findById(accountId, userId);
    if (!account) {
      throw new EntityNotFoundException(`${label} no encontrada`);
    }
    if (account.status === 'INACTIVE') {
      throw new DomainValidationException(`La cuenta "${account.name}" está inactiva`);
    }
    if (isControlAccount(account) || !account.isCashOrBank) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" debe ser una cuenta líquida (efectivo o banco)`,
      );
    }
    return account;
  }

  private async validateExpenseAccount(userId: string, accountId: string): Promise<Account> {
    const account = await this.accountRepository.findById(accountId, userId);
    if (!account) {
      throw new EntityNotFoundException(`Categoría de gasto con ID ${accountId} no encontrada`);
    }
    if (account.status === 'INACTIVE') {
      throw new DomainValidationException(`La categoría "${account.name}" está inactiva`);
    }
    if (account.type !== 'EXPENSE' || account.isCashOrBank || isControlAccount(account)) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" debe ser una categoría de Gasto operable`,
      );
    }
    return account;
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
        if (parsed.openingMode === 'NEW') {
          disbursementAccount = await this.validateLiquidAccount(
            userId,
            parsed.disbursementAccountId!,
            'Cuenta de acreditación',
          );
        }

        const defaultPaymentId =
          parsed.defaultPaymentAccountId ||
          (parsed.openingMode === 'NEW' ? parsed.disbursementAccountId || null : null);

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

        // Determinar contrapartida contable del asiento de apertura
        let counterpartAccountId: string;
        let txDescription: string;
        if (parsed.openingMode === 'NEW' && disbursementAccount?.id) {
          counterpartAccountId = disbursementAccount.id;
          txDescription = `[Préstamo] Desembolso · ${uniqueLiabilityName}`;
        } else {
          const capitalAccount = await this.systemAccountService.getOrCreateSystemAccount(
            userId,
            'CAPITAL',
          );
          counterpartAccountId = capitalAccount.id;
          txDescription = `[Préstamo] Apertura de deuda · ${uniqueLiabilityName}`;
        }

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
