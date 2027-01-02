import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { Currency } from '@/currencies/domain/models/currency.model';
import { CurrencyRepository } from '@/currencies/domain/repositories/currency.repository';
import { Account as LedgerAccount } from '@/ledger/domain/models/ledger.model';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { CreateLoanUseCase } from '@/loans/application/use-cases/create-loan.use-case';
import { GetLoansUseCase } from '@/loans/application/use-cases/get-loans.use-case';
import { LoanRepository } from '@/loans/domain/repositories/loan.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CUR_PYG_ID = '22222222-2222-4222-8222-222222222222';
const CUR_USD_ID = '33333333-3333-4333-8333-333333333333';
const ACC_BANK_ID = '44444444-4444-4444-8444-444444444444';
const ACC_CAPITAL_ID = '55555555-5555-4555-8555-555555555555';
const ACC_INTEREST_ID = '66666666-6666-4666-8666-666666666666';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COL_INT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';

describe('CreateLoanUseCase', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function buildCreateContext(overrides?: {
    currency?: Partial<Currency>;
    existingLiability?: boolean;
  }) {
    const currency: Currency = {
      id: overrides?.currency?.id || CUR_PYG_ID,
      code: overrides?.currency?.code || 'PYG',
      name: overrides?.currency?.code || 'Guaraní',
      symbol: overrides?.currency?.symbol || '₲',
      decimalPlaces: overrides?.currency?.decimalPlaces ?? 0,
      rateToBase: overrides?.currency?.rateToBase ?? 1,
      defaultRateToUsd: 1,
      isBase: overrides?.currency?.isBase ?? true,
    };

    const bankAcc = new Account(
      ACC_BANK_ID,
      USER_ID,
      'Banco Itaú',
      'ASSET',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      true,
      null,
      null,
      false,
      null,
    );

    const interestAcc = new Account(
      ACC_INTEREST_ID,
      USER_ID,
      'Intereses y Cargos Financieros',
      'EXPENSE',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      false,
      null,
      null,
      false,
      null,
    );

    const capitalAcc = new LedgerAccount(
      ACC_CAPITAL_ID,
      USER_ID,
      'Capital Inicial',
      'EQUITY',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      null,
      'CAPITAL',
      false,
      false,
      null,
    );

    const accountRepository = {
      findById: jest.fn(async (id: string) => {
        if (id === ACC_BANK_ID) return bankAcc;
        if (id === ACC_INTEREST_ID) return interestAcc;
        return null;
      }),
      save: jest.fn(async (account: Account) => ({ ...account, id: ACC_LIABILITY_ID })),
    } as unknown as jest.Mocked<AccountRepository>;

    const currencyRepository = {
      findById: jest.fn().mockResolvedValue(currency),
    } as unknown as jest.Mocked<CurrencyRepository>;

    let seq = 0;
    const loanRepository = {
      createLoan: jest.fn(async (input) => ({
        ...input,
        id: LOAN_ID,
        chargeColumns: [],
        installments: [],
        createdAt: new Date(),
      })),
      setTransactionOriginEntityId: jest.fn().mockResolvedValue(undefined),
      saveChargeColumn: jest.fn(async (input) => ({ ...input, id: COL_INT_ID })),
      saveInstallments: jest.fn(async (inputs) =>
        inputs.map((item) => ({ ...item, id: `row-${++seq}`, allocations: [] })),
      ),
    } as unknown as jest.Mocked<LoanRepository>;

    const systemAccountService = {
      resolveUniqueAccountName: jest
        .fn()
        .mockResolvedValue(
          overrides?.existingLiability ? 'Préstamo Personal (2)' : 'Préstamo Personal',
        ),
      getOrCreateSystemAccount: jest.fn().mockResolvedValue(capitalAcc),
      postDoubleEntry: jest
        .fn()
        .mockResolvedValue({ transaction: { id: TX_INIT_ID }, entries: [] }),
    } as unknown as SystemAccountService;

    const getLoansUseCase = {
      getById: jest.fn().mockResolvedValue({ id: LOAN_ID }),
    } as unknown as GetLoansUseCase;

    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const userCurrencyService = {
      getUserBaseCurrency: jest.fn().mockResolvedValue(currency),
      getRateToBase: jest.fn().mockResolvedValue(Number(currency.rateToBase ?? 1)),
    } as unknown as UserCurrencyService;

    return {
      useCase: new CreateLoanUseCase(
        txManager,
        loanRepository,
        accountRepository,
        currencyRepository,
        systemAccountService,
        getLoansUseCase,
        userCurrencyService,
      ),
      accountRepository,
      loanRepository,
      systemAccountService,
    };
  }

  it('creates NEW loan crediting dedicated LOAN liability, debiting bank, and converts FX to base', async () => {
    const { useCase, accountRepository, loanRepository, systemAccountService } = buildCreateContext(
      {
        currency: {
          id: CUR_USD_ID,
          code: 'USD',
          decimalPlaces: 2,
          rateToBase: 7500,
          isBase: false,
        },
        existingLiability: true,
      },
    );

    await useCase.execute(USER_ID, {
      name: 'Préstamo Personal',
      currencyId: CUR_USD_ID,
      openingMode: 'NEW',
      openingDate: '2026-11-15',
      disbursementAccountId: ACC_BANK_ID,
      defaultPaymentAccountId: ACC_BANK_ID,
      annualRate: 9,
      startInstallmentNumber: 1,
      chargeColumns: [
        {
          clientKey: 'interest',
          name: 'Interés',
          expenseAccountId: ACC_INTEREST_ID,
          isActive: true,
          sortOrder: 0,
        },
      ],
      installments: [
        {
          installmentNumber: 1,
          dueDate: '2026-12-15',
          principalAmount: 500,
          charges: { interest: 10 },
        },
        {
          installmentNumber: 2,
          dueDate: '2027-01-15',
          principalAmount: 500,
          charges: { interest: 5 },
        },
      ],
    });

    expect(accountRepository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Préstamo Personal (2)',
        type: 'LIABILITY',
        controlType: 'LOAN',
        isControlAccount: true,
      }),
    );
    expect(systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        accountingDate: '2026-11-15',
        debitAccountId: ACC_BANK_ID,
        creditAccountId: ACC_LIABILITY_ID,
        amountBase: 7500000,
        originModule: 'LOAN',
      }),
    );
    expect(loanRepository.setTransactionOriginEntityId).toHaveBeenCalledWith(TX_INIT_ID, LOAN_ID);
  });

  it('creates ONGOING loan against CAPITAL system account without bank disbursement', async () => {
    const { useCase, systemAccountService } = buildCreateContext();

    await useCase.execute(USER_ID, {
      name: 'Préstamo Auto Itaú',
      openingMode: 'ONGOING',
      openingDate: '2026-11-01',
      disbursementAccountId: null,
      defaultPaymentAccountId: ACC_BANK_ID,
      annualRate: 13.5,
      startInstallmentNumber: 7,
      totalInstallmentsCount: 24,
      chargeColumns: [
        {
          clientKey: 'interest',
          name: 'Interés',
          expenseAccountId: ACC_INTEREST_ID,
          isActive: true,
          sortOrder: 0,
        },
      ],
      installments: [
        {
          installmentNumber: 7,
          dueDate: '2026-12-05',
          principalAmount: 2000000,
          charges: { interest: 150000 },
        },
      ],
    });

    expect(systemAccountService.getOrCreateSystemAccount).toHaveBeenCalledWith(USER_ID, 'CAPITAL');
    expect(systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        debitAccountId: ACC_CAPITAL_ID,
        creditAccountId: ACC_LIABILITY_ID,
        amountBase: 2000000,
      }),
    );
  });

  it('opens NEW estimated loan against CAPITAL when skipDisbursementEntry is true', async () => {
    const { useCase, loanRepository, systemAccountService } = buildCreateContext();

    await useCase.execute(USER_ID, {
      name: 'Préstamo Estimado',
      openingMode: 'NEW',
      openingDate: '2027-01-01',
      disbursementAccountId: null,
      defaultPaymentAccountId: null,
      annualRate: 24,
      isEstimated: true,
      skipDisbursementEntry: true,
      startInstallmentNumber: 1,
      totalInstallmentsCount: 1,
      chargeColumns: [
        {
          clientKey: 'seguro',
          name: 'Seguro',
          expenseAccountId: ACC_INTEREST_ID,
          isActive: true,
          sortOrder: 0,
          chargeKind: 'fixed',
          ruleValue: 25000,
          includedInPayment: true,
        },
      ],
      installments: [
        {
          installmentNumber: 1,
          dueDate: '2027-02-01',
          principalAmount: 825000,
          charges: { seguro: 25000 },
          manualOverrides: ['seguro'],
        },
      ],
    });

    expect(systemAccountService.getOrCreateSystemAccount).toHaveBeenCalledWith(USER_ID, 'CAPITAL');
    expect(systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        debitAccountId: ACC_CAPITAL_ID,
        creditAccountId: ACC_LIABILITY_ID,
        description: expect.stringContaining('Apertura estimada'),
      }),
    );
    expect(loanRepository.createLoan).toHaveBeenCalledWith(
      expect.objectContaining({
        isEstimated: true,
      }),
    );
    expect(loanRepository.saveChargeColumn).toHaveBeenCalledWith(
      expect.objectContaining({
        chargeKind: 'fixed',
        ruleValue: 25000,
        includedInPayment: true,
      }),
    );
  });

  it('remaps custom charge clientKey to persisted column ID in manualOverridesJson (AC-06)', async () => {
    const { useCase, loanRepository } = buildCreateContext();

    await useCase.execute(USER_ID, {
      name: 'Préstamo con override en cargo custom',
      currencyId: CUR_PYG_ID,
      openingMode: 'ONGOING',
      openingDate: '2027-01-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 1,
      chargeColumns: [
        {
          clientKey: 'chg_temp_seguro',
          name: 'Seguro',
          expenseAccountId: ACC_INTEREST_ID,
          isActive: true,
          sortOrder: 0,
          chargeKind: 'fixed',
          ruleValue: 25000,
          includedInPayment: true,
        },
      ],
      installments: [
        {
          installmentNumber: 1,
          dueDate: '2027-02-01',
          principalAmount: 825000,
          charges: { chg_temp_seguro: 40000 },
          manualOverrides: ['chg_temp_seguro', 'principal'],
        },
      ],
    });

    expect(loanRepository.saveInstallments).toHaveBeenCalledWith([
      expect.objectContaining({
        chargesJson: { [COL_INT_ID]: 40000 },
        manualOverridesJson: [COL_INT_ID, 'principal'],
      }),
    ]);
  });
});
