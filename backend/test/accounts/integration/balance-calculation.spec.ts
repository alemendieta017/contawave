import { Test, TestingModule } from '@nestjs/testing';
import { GetAccountsSummaryUseCase } from '@/accounts/application/use-cases/get-accounts-summary.use-case';
import {
  AccountsSummaryQueryPort,
  SummaryAccountRow,
} from '@/accounts/application/ports/accounts-summary-query.port';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('Balance Calculation and Net Worth Integration Tests', () => {
  let useCase: GetAccountsSummaryUseCase;
  let accountsSummaryQueryMock: jest.Mocked<AccountsSummaryQueryPort>;

  const makeAccountRow = (
    id: string,
    name: string,
    type: SummaryAccountRow['type'],
    status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE',
  ): SummaryAccountRow => ({
    id,
    name,
    type,
    currencyId: 'curr-1',
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    parentId: null,
    status,
    isCashOrBank: false,
    systemRole: null,
    isControlAccount: false,
    controlType: null,
  });

  beforeEach(async () => {
    accountsSummaryQueryMock = {
      listAccountsWithDetails: jest.fn(),
      getSummaryCalculationInputs: jest.fn(),
      getAccountEntrySums: jest.fn(),
      createBalanceTransaction: jest.fn(),
    };

    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GetAccountsSummaryUseCase,
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
        {
          provide: AccountsSummaryQueryPort,
          useValue: accountsSummaryQueryMock,
        },
        {
          provide: UserCurrencyService,
          useValue: {
            getRateMapForUser: jest.fn().mockResolvedValue(new Map()),
          },
        },
      ],
    }).compile();

    useCase = module.get<GetAccountsSummaryUseCase>(GetAccountsSummaryUseCase);
  });

  it('should correctly fallback to calculating all journal entries when no closed periods exist', async () => {
    const userId = 'user-uuid';

    accountsSummaryQueryMock.getSummaryCalculationInputs.mockResolvedValue({
      accounts: [
        makeAccountRow('acc-cash', 'Cash', 'ASSET'),
        makeAccountRow('acc-bank', 'Bank', 'ASSET'),
        makeAccountRow('acc-debt', 'Loan', 'LIABILITY'),
        makeAccountRow('acc-food', 'Food', 'EXPENSE'),
      ],
      loanIdByLiabilityAccountId: new Map(),
      creditCardIdByLiabilityAccountId: new Map(),
      baseBalances: new Map(),
      incrementalSums: {
        'acc-cash': { DEBIT: 100000, CREDIT: 30000 },
        'acc-bank': { DEBIT: 50000, CREDIT: 10000 },
        'acc-debt': { DEBIT: 0, CREDIT: 20000 },
        'acc-food': { DEBIT: 15000, CREDIT: 0 },
      },
    });

    const result = await useCase.execute(userId);

    expect(result).toBeDefined();
    // Assets: Cash (70k) + Bank (40k) = 110k
    // Liabilities: Loan = 20k
    // Net Worth = 110k - 20k = 90k
    expect(result.netWorth).toBe(90000);
    expect(result.totalAssets).toBe(110000);
    expect(result.totalLiabilities).toBe(20000);

    const cashSummary = result.accounts.find((a) => a.id === 'acc-cash');
    expect(cashSummary?.balance).toBe(70000);
  });

  it('should accurately combine account_period_balances snapshot with incremental journal entries after last closed period', async () => {
    const userId = 'user-uuid';

    accountsSummaryQueryMock.getSummaryCalculationInputs.mockResolvedValue({
      accounts: [
        makeAccountRow('acc-cash', 'Cash', 'ASSET'),
        makeAccountRow('acc-bank', 'Bank', 'ASSET'),
        makeAccountRow('acc-debt', 'Loan', 'LIABILITY'),
        makeAccountRow('acc-new', 'New Account Post-Close', 'ASSET'),
        makeAccountRow('acc-inactive', 'Old Account Inactive', 'ASSET', 'INACTIVE'),
      ],
      loanIdByLiabilityAccountId: new Map(),
      creditCardIdByLiabilityAccountId: new Map(),
      baseBalances: new Map([
        ['acc-cash', 100000],
        ['acc-bank', 50000],
        ['acc-debt', 30000],
        ['acc-inactive', 12000],
      ]),
      incrementalSums: {
        'acc-cash': { DEBIT: 20000, CREDIT: 5000 },
        'acc-bank': { DEBIT: 0, CREDIT: 10000 },
        'acc-debt': { DEBIT: 5000, CREDIT: 0 },
        'acc-new': { DEBIT: 8000, CREDIT: 0 },
      },
    });

    const result = await useCase.execute(userId);

    // Assert account balances
    const cash = result.accounts.find((a) => a.id === 'acc-cash');
    expect(cash?.balance).toBe(115000);

    const bank = result.accounts.find((a) => a.id === 'acc-bank');
    expect(bank?.balance).toBe(40000);

    const debt = result.accounts.find((a) => a.id === 'acc-debt');
    expect(debt?.balance).toBe(25000);

    const newAcc = result.accounts.find((a) => a.id === 'acc-new');
    expect(newAcc?.balance).toBe(8000);

    const inactiveAcc = result.accounts.find((a) => a.id === 'acc-inactive');
    expect(inactiveAcc?.balance).toBe(12000);

    // Total Assets: Cash (115k) + Bank (40k) + New (8k) + Inactive (12k) = 175000
    expect(result.totalAssets).toBe(175000);

    // Total Liabilities: Debt = 25000
    expect(result.totalLiabilities).toBe(25000);

    // Net Worth = 175000 - 25000 = 150000
    expect(result.netWorth).toBe(150000);
  });
});
