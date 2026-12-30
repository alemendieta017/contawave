import { Test, TestingModule } from '@nestjs/testing';
import { BalanceSheetUseCase } from '@/reports/application/use-cases/balance-sheet.use-case';
import { IncomeStatementUseCase } from '@/reports/application/use-cases/income-statement.use-case';
import {
  ReportAccountRecord,
  ReportPeriodBalanceRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('Fast Reports (Balance Sheet & Income Statement) Integration Tests', () => {
  let balanceSheetUseCase: BalanceSheetUseCase;
  let incomeStatementUseCase: IncomeStatementUseCase;
  let reportsQueryMock: jest.Mocked<ReportsQueryPort>;

  const makeAccount = (
    overrides: Partial<ReportAccountRecord> & {
      id: string;
      name: string;
      type: ReportAccountRecord['type'];
    },
  ): ReportAccountRecord => ({
    userId: 'user-uuid',
    parentId: null,
    status: 'ACTIVE',
    isCashOrBank: false,
    systemRole: null,
    isControlAccount: false,
    controlType: null,
    ...overrides,
  });

  const makeBalance = (
    overrides: Partial<ReportPeriodBalanceRecord> & { accountId: string; periodId: string },
  ): ReportPeriodBalanceRecord => ({
    openingBalance: 0,
    totalDebits: 0,
    totalCredits: 0,
    closingBalance: 0,
    ...overrides,
  });

  beforeEach(async () => {
    reportsQueryMock = {
      findPeriodByIdOrName: jest.fn().mockResolvedValue(null),
      findPeriodsByIdsOrNames: jest.fn().mockResolvedValue([]),
      findPeriodContainingDate: jest.fn().mockResolvedValue(null),
      findLatestPeriodBeforeDate: jest.fn().mockResolvedValue(null),
      findLatestClosedPeriod: jest.fn().mockResolvedValue(null),
      findAllPeriodsOrdered: jest.fn().mockResolvedValue([]),
      findPeriodByStartOrName: jest.fn().mockResolvedValue(null),
      ensureMonthlyPeriods: jest.fn().mockResolvedValue([]),
      findUserAccounts: jest.fn().mockResolvedValue([]),
      findAccountPeriodBalances: jest.fn().mockResolvedValue([]),
      findAccountPeriodBalancesWithAccounts: jest.fn().mockResolvedValue([]),
      findLatestCashClosingBalancesBeforeDate: jest.fn().mockResolvedValue([]),
      sumJournalEntriesByAccountAndType: jest.fn().mockResolvedValue([]),
      findCommitmentsForBreakdown: jest.fn().mockResolvedValue([]),
      findBudgetItemsForPeriod: jest.fn().mockResolvedValue([]),
      findTransactionsWithEntriesInRange: jest.fn().mockResolvedValue([]),
      findSettlementCategoryMetaByTransactionIds: jest.fn().mockResolvedValue([]),
      findExcludedCardStructuralTxIds: jest.fn().mockResolvedValue(new Set<string>()),
      findAllTransactionsWithEntriesOrdered: jest.fn().mockResolvedValue([]),
      deleteAllAccountPeriodBalancesForUser: jest.fn().mockResolvedValue(undefined),
      saveReconstructedBalances: jest.fn().mockResolvedValue(undefined),
      sumCategoryEntries: jest.fn().mockResolvedValue([]),
      getNetWorthHistory: jest.fn().mockResolvedValue([]),
      findTransactionsForExcelExport: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        BalanceSheetUseCase,
        IncomeStatementUseCase,
        {
          provide: ReportsQueryPort,
          useValue: reportsQueryMock,
        },
      ],
    }).compile();

    balanceSheetUseCase = module.get<BalanceSheetUseCase>(BalanceSheetUseCase);
    incomeStatementUseCase = module.get<IncomeStatementUseCase>(IncomeStatementUseCase);
  });

  describe('BalanceSheetUseCase', () => {
    const userId = 'user-uuid';
    const periodId = 'period-uuid';

    it('should throw EntityNotFoundException if period does not exist or does not belong to the user', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(null);

      await expect(
        balanceSheetUseCase.execute(userId, { mode: 'period', periodId }),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('should calculate balance sheet correctly and verify if balanced', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: periodId,
        name: '2026-03',
        userId,
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        status: 'OPEN',
      };

      const mockAccounts = [
        makeAccount({ id: 'acc-asset-1', name: 'Cash', type: 'ASSET' }),
        makeAccount({ id: 'acc-asset-2', name: 'Accounts Receivable', type: 'ASSET' }),
        makeAccount({ id: 'acc-liability-1', name: 'Accounts Payable', type: 'LIABILITY' }),
        makeAccount({ id: 'acc-equity-1', name: 'Common Stock', type: 'EQUITY' }),
      ];

      const mockBalances = [
        makeBalance({ accountId: 'acc-asset-1', periodId, closingBalance: 15000.5 }),
        makeBalance({ accountId: 'acc-liability-1', periodId, closingBalance: 5000.2 }),
        makeBalance({ accountId: 'acc-equity-1', periodId, closingBalance: 10000.3 }),
      ];

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue(mockAccounts);
      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue(mockBalances);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'period',
        periodId,
      })) as any;

      expect(result.period).toBe('2026-03');
      expect(result.assets).toEqual([
        { accountId: 'acc-asset-2', name: 'Accounts Receivable', balance: 0.0 },
        { accountId: 'acc-asset-1', name: 'Cash', balance: 15000.5 },
      ]);
      expect(result.liabilities).toEqual([
        { accountId: 'acc-liability-1', name: 'Accounts Payable', balance: 5000.2 },
      ]);
      expect(result.equity).toEqual([]);

      expect(result.totalAssets).toBe(15000.5);
      expect(result.totalLiabilities).toBeCloseTo(5000.2, 4);
      expect(result.totalEquity).toBeCloseTo(10000.3, 4);
      expect(result.netWorth).toBeCloseTo(10000.3, 4);
      expect(result.balanced).toBe(true);
      expect(result.isBalanced).toBe(true);
    });

    it('should resolve period by YYYY-MM name string if periodId is passed as name', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: 'uuid-2026-08',
        name: '2026-08',
        userId,
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-1', name: 'Banco', type: 'ASSET' }),
      ]);
      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({ accountId: 'acc-1', periodId: 'uuid-2026-08', closingBalance: 5000 }),
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'period',
        periodId: '2026-08',
      })) as any;

      expect(result.period).toBe('2026-08');
      expect(result.totalAssets).toBe(5000);
      expect(result.netWorth).toBe(5000);
    });

    it('should compute netWorth and totalEquity directly as totalAssets - totalLiabilities in period mode', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: periodId,
        name: '2026-03',
        userId,
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-asset-1', name: 'Cash', type: 'ASSET' }),
        makeAccount({ id: 'acc-liability-1', name: 'Accounts Payable', type: 'LIABILITY' }),
      ]);
      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({ accountId: 'acc-asset-1', periodId, closingBalance: 100.0 }),
        makeBalance({ accountId: 'acc-liability-1', periodId, closingBalance: 80.0 }),
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'period',
        periodId,
      })) as any;

      expect(result.totalAssets).toBe(100.0);
      expect(result.totalLiabilities).toBe(80.0);
      expect(result.totalEquity).toBe(20.0);
      expect(result.netWorth).toBe(20.0);
      expect(result.balanced).toBe(true);
    });

    it('should collapse child accounts by depth level correctly', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: periodId,
        name: '2026-03',
        userId,
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-cash', name: 'Cash', type: 'ASSET', parentId: null }),
        makeAccount({ id: 'acc-petty', name: 'Petty Cash', type: 'ASSET', parentId: 'acc-cash' }),
        makeAccount({
          id: 'acc-local-petty',
          name: 'Local Petty Cash',
          type: 'ASSET',
          parentId: 'acc-petty',
        }),
      ]);
      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({ accountId: 'acc-cash', periodId, closingBalance: 1000.0 }),
        makeBalance({ accountId: 'acc-petty', periodId, closingBalance: 500.0 }),
        makeBalance({ accountId: 'acc-local-petty', periodId, closingBalance: 100.0 }),
      ]);

      // Depth = 1: Should roll up everything to Cash (depth 1)
      const resultD1 = (await balanceSheetUseCase.execute(userId, {
        mode: 'period',
        periodId,
        depth: 1,
      })) as any;

      expect(resultD1.assets).toEqual([{ accountId: 'acc-cash', name: 'Cash', balance: 1600.0 }]);

      // Depth = 2: Should keep Cash and Petty Cash, and roll up Local Petty Cash to Petty Cash
      const resultD2 = (await balanceSheetUseCase.execute(userId, {
        mode: 'period',
        periodId,
        depth: 2,
      })) as any;

      expect(resultD2.assets).toEqual([
        { accountId: 'acc-cash', name: 'Cash', balance: 1000.0 },
        { accountId: 'acc-petty', name: 'Petty Cash', balance: 600.0 },
      ]);
    });

    it('should calculate date mode balance sheet correctly', async () => {
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-asset-1', name: 'Cash', type: 'ASSET' }),
        makeAccount({ id: 'acc-liability-1', name: 'Accounts Payable', type: 'LIABILITY' }),
      ]);

      reportsQueryMock.sumJournalEntriesByAccountAndType.mockResolvedValue([
        { accountId: 'acc-asset-1', entryType: 'DEBIT', total: 1500 },
        { accountId: 'acc-asset-1', entryType: 'CREDIT', total: 500 },
        { accountId: 'acc-liability-1', entryType: 'CREDIT', total: 1000 },
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'date',
        date: '2026-07-02',
      })) as any;

      expect(result.date).toBe('2026-07-02');
      expect(result.assets).toEqual([{ accountId: 'acc-asset-1', name: 'Cash', balance: 1000.0 }]);
      expect(result.liabilities).toEqual([
        { accountId: 'acc-liability-1', name: 'Accounts Payable', balance: 1000.0 },
      ]);
      expect(result.balanced).toBe(true);
      expect(reportsQueryMock.sumJournalEntriesByAccountAndType).toHaveBeenCalledWith(userId, {
        endDate: '2026-07-02',
      });
    });

    it('should calculate comparative mode balance sheet correctly', async () => {
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([
        {
          id: 'period-1',
          name: '2026-01',
          startDate: '2026-01-01',
          endDate: '2026-01-31',
          status: 'OPEN',
          userId,
        },
        {
          id: 'period-2',
          name: '2026-02',
          startDate: '2026-02-01',
          endDate: '2026-02-28',
          status: 'OPEN',
          userId,
        },
      ]);

      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-asset-1', name: 'Cash', type: 'ASSET' }),
        makeAccount({ id: 'acc-liability-1', name: 'Accounts Payable', type: 'LIABILITY' }),
      ]);

      reportsQueryMock.findAccountPeriodBalances.mockImplementation(async (pId: string) => {
        if (pId === 'period-1') {
          return [
            makeBalance({ accountId: 'acc-asset-1', periodId: 'period-1', closingBalance: 1200 }),
            makeBalance({
              accountId: 'acc-liability-1',
              periodId: 'period-1',
              closingBalance: 400,
            }),
          ];
        }
        if (pId === 'period-2') {
          return [
            makeBalance({ accountId: 'acc-asset-1', periodId: 'period-2', closingBalance: 1500 }),
            makeBalance({
              accountId: 'acc-liability-1',
              periodId: 'period-2',
              closingBalance: 500,
            }),
          ];
        }
        return [];
      });

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'comparative',
        periodIds: ['period-1', 'period-2'],
      })) as any;

      expect(result.mode).toBe('comparative');
      expect(result.periods).toEqual(['2026-01', '2026-02']);
      expect(result.assets).toEqual([
        { accountId: 'acc-asset-1', name: 'Cash', balances: [1200.0, 1500.0] },
      ]);
      expect(result.liabilities).toEqual([
        { accountId: 'acc-liability-1', name: 'Accounts Payable', balances: [400.0, 500.0] },
      ]);
      expect(result.totalAssets).toEqual([1200, 1500]);
      expect(result.totalLiabilities).toEqual([400, 500]);
      expect(result.totalEquity).toEqual([800, 1000]);
      expect(result.netWorth).toEqual([800, 1000]);
      expect(result.balanced).toEqual([true, true]);
    });

    it('should calculate Resultados Acumulados and Resultado del Ejercicio correctly in date mode when previous years are unclosed', async () => {
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-cash', name: 'Cash', type: 'ASSET' }),
        makeAccount({ id: 'acc-ap', name: 'Accounts Payable', type: 'LIABILITY' }),
        makeAccount({
          id: 'acc-retained',
          name: 'Resultados Acumulados',
          type: 'EQUITY',
          systemRole: 'RETAINED_EARNINGS',
        }),
      ]);

      reportsQueryMock.findPeriodContainingDate.mockResolvedValue({
        id: 'p-2026-06',
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
        userId,
      });

      reportsQueryMock.sumJournalEntriesByAccountAndType.mockResolvedValue([
        { accountId: 'acc-cash', entryType: 'DEBIT', total: 20000 },
        { accountId: 'acc-ap', entryType: 'CREDIT', total: 9000 },
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'date',
        date: '2026-06-15',
      })) as any;

      expect(result.date).toBe('2026-06-15');
      expect(result.assets).toEqual([{ accountId: 'acc-cash', name: 'Cash', balance: 20000.0 }]);
      expect(result.liabilities).toEqual([
        { accountId: 'acc-ap', name: 'Accounts Payable', balance: 9000.0 },
      ]);
      expect(result.equity).toEqual([]);
      expect(result.totalEquity).toBe(11000.0);
      expect(result.balanced).toBe(true);
    });

    it('should calculate Resultados Acumulados in date mode when no fiscal year exists for target date', async () => {
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-cash', name: 'Cash', type: 'ASSET' }),
        makeAccount({ id: 'acc-capital', name: 'Capital', type: 'EQUITY' }),
        makeAccount({
          id: 'acc-retained',
          name: 'Resultados Acumulados',
          type: 'EQUITY',
          systemRole: 'RETAINED_EARNINGS',
        }),
      ]);

      reportsQueryMock.findPeriodContainingDate.mockResolvedValue(null);
      reportsQueryMock.findLatestPeriodBeforeDate.mockResolvedValue(null);
      reportsQueryMock.sumJournalEntriesByAccountAndType.mockResolvedValue([
        { accountId: 'acc-cash', entryType: 'DEBIT', total: 131000 },
        { accountId: 'acc-capital', entryType: 'CREDIT', total: 120000 },
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'date',
        date: '2026-08-10',
      })) as any;

      expect(result.mode).toBe('date');
      expect(result.totalAssets).toBe(131000);
      expect(result.totalLiabilities).toBe(0);
      expect(result.totalEquity).toBe(131000);
      expect(result.balanced).toBe(true);
      expect(result.equity).toEqual([]);
    });

    it('should use pre-calculated opening balance for date mode when current period exists', async () => {
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-cash', name: 'Cash', type: 'ASSET' }),
      ]);

      reportsQueryMock.findPeriodContainingDate.mockResolvedValue({
        id: 'period-2026-08',
        name: '2026-08',
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
        userId,
      });

      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({ accountId: 'acc-cash', periodId: 'period-2026-08', openingBalance: 5000 }),
      ]);

      reportsQueryMock.sumJournalEntriesByAccountAndType.mockResolvedValue([
        { accountId: 'acc-cash', entryType: 'DEBIT', total: 1200 },
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'date',
        date: '2026-08-09',
      })) as any;

      expect(result.mode).toBe('date');
      expect(result.assets).toEqual([{ accountId: 'acc-cash', name: 'Cash', balance: 6200.0 }]);
      expect(result.totalAssets).toBe(6200.0);
    });

    it('should calculate Resultados Acumulados and Resultado del Ejercicio correctly in period mode', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: periodId,
        name: '2026-06',
        userId,
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-cash', name: 'Cash', type: 'ASSET' }),
        makeAccount({ id: 'acc-ap', name: 'Accounts Payable', type: 'LIABILITY' }),
        makeAccount({ id: 'acc-rev', name: 'Revenue', type: 'INCOME' }),
        makeAccount({ id: 'acc-exp', name: 'Expense', type: 'EXPENSE' }),
        makeAccount({
          id: 'acc-retained',
          name: 'Resultados Acumulados',
          type: 'EQUITY',
          systemRole: 'RETAINED_EARNINGS',
        }),
      ]);

      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({ accountId: 'acc-cash', periodId, closingBalance: 20000 }),
        makeBalance({ accountId: 'acc-ap', periodId, closingBalance: 9000 }),
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'period',
        periodId,
      })) as any;

      expect(result.assets).toEqual([{ accountId: 'acc-cash', name: 'Cash', balance: 20000.0 }]);
      expect(result.liabilities).toEqual([
        { accountId: 'acc-ap', name: 'Accounts Payable', balance: 9000.0 },
      ]);
      expect(result.equity).toEqual([]);
      expect(result.totalEquity).toBe(11000.0);
      expect(result.balanced).toBe(true);
    });

    it('should omit zero-balance system accounts from equity report section', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: periodId,
        name: '2026-03',
        userId,
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-cash', name: 'Cash', type: 'ASSET' }),
        makeAccount({ id: 'acc-stock', name: 'Common Stock', type: 'EQUITY' }),
        makeAccount({
          id: 'acc-ni',
          name: 'Resultado del Ejercicio',
          type: 'EQUITY',
          systemRole: 'NET_INCOME',
        }),
        makeAccount({
          id: 'acc-re',
          name: 'Resultados Acumulados',
          type: 'EQUITY',
          systemRole: 'RETAINED_EARNINGS',
        }),
      ]);

      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({ accountId: 'acc-cash', periodId, closingBalance: 1000 }),
        makeBalance({ accountId: 'acc-stock', periodId, closingBalance: 1000 }),
        makeBalance({ accountId: 'acc-ni', periodId, closingBalance: 0 }),
        makeBalance({ accountId: 'acc-re', periodId, closingBalance: 0 }),
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'period',
        periodId,
      })) as any;

      expect(result.equity).toEqual([]);
      expect(result.totalEquity).toBe(1000.0);
      expect(result.balanced).toBe(true);
    });

    it('should include inactive accounts with non-zero balances and balance the balance sheet', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: periodId,
        name: '2026-03',
        userId,
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({
          id: 'acc-cash-inactive',
          name: 'Efectivo',
          type: 'ASSET',
          status: 'INACTIVE',
        }),
        makeAccount({ id: 'acc-capital', name: 'Capital Inicial', type: 'EQUITY' }),
        makeAccount({
          id: 'acc-zero-inactive',
          name: 'Old Bank Account',
          type: 'ASSET',
          status: 'INACTIVE',
        }),
      ]);

      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({ accountId: 'acc-cash-inactive', periodId, closingBalance: 131000 }),
        makeBalance({ accountId: 'acc-capital', periodId, closingBalance: 131000 }),
        makeBalance({ accountId: 'acc-zero-inactive', periodId, closingBalance: 0 }),
      ]);

      const result = (await balanceSheetUseCase.execute(userId, {
        mode: 'period',
        periodId,
      })) as any;

      expect(result.assets).toEqual([
        { accountId: 'acc-cash-inactive', name: 'Efectivo', balance: 131000 },
      ]);
      expect(result.assets.some((a: any) => a.accountId === 'acc-zero-inactive')).toBe(false);

      expect(result.totalAssets).toBe(131000);
      expect(result.totalEquity).toBe(131000);
      expect(result.balanced).toBe(true);
    });
  });

  describe('IncomeStatementUseCase', () => {
    const userId = 'user-uuid';
    const periodId = 'period-uuid';

    it('should throw EntityNotFoundException if period does not exist or does not belong to the user', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(null);

      await expect(incomeStatementUseCase.execute(userId, periodId)).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('should calculate income statement correctly', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: periodId,
        name: '2026-03',
        userId,
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'acc-income-1', name: 'Sales Revenue', type: 'INCOME' }),
        makeAccount({ id: 'acc-income-2', name: 'Service Revenue', type: 'INCOME' }),
        makeAccount({ id: 'acc-expense-1', name: 'Rent Expense', type: 'EXPENSE' }),
        makeAccount({ id: 'acc-expense-2', name: 'Utilities Expense', type: 'EXPENSE' }),
      ]);

      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({ accountId: 'acc-income-1', periodId, totalDebits: 200, totalCredits: 2000 }),
        makeBalance({ accountId: 'acc-expense-1', periodId, totalDebits: 800, totalCredits: 0 }),
        makeBalance({ accountId: 'acc-expense-2', periodId, totalDebits: 150, totalCredits: 50 }),
      ]);

      const result = await incomeStatementUseCase.execute(userId, periodId);

      expect(result.period).toBe('2026-03');
      expect(result.income).toEqual([
        { accountId: 'acc-income-1', name: 'Sales Revenue', amount: 1800 },
        { accountId: 'acc-income-2', name: 'Service Revenue', amount: 0 },
      ]);
      expect(result.expenses).toEqual([
        { accountId: 'acc-expense-1', name: 'Rent Expense', amount: 800 },
        { accountId: 'acc-expense-2', name: 'Utilities Expense', amount: 100 },
      ]);

      expect(result.totalIncome).toBe(1800);
      expect(result.totalExpenses).toBe(900);
      expect(result.netProfit).toBe(900);
    });

    it('should include inactive accounts with movements and omit inactive accounts with zero movements', async () => {
      const mockPeriod: ReportPeriodRecord = {
        id: periodId,
        name: '2026-03',
        userId,
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        status: 'OPEN',
      };

      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(mockPeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({
          id: 'acc-inc-inactive-with-mov',
          name: 'Old Service Income',
          type: 'INCOME',
          status: 'INACTIVE',
        }),
        makeAccount({
          id: 'acc-inc-inactive-zero',
          name: 'Unused Income',
          type: 'INCOME',
          status: 'INACTIVE',
        }),
        makeAccount({ id: 'acc-exp-active', name: 'Rent Expense', type: 'EXPENSE' }),
      ]);

      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        makeBalance({
          accountId: 'acc-inc-inactive-with-mov',
          periodId,
          totalDebits: 0,
          totalCredits: 5000,
        }),
        makeBalance({
          accountId: 'acc-inc-inactive-zero',
          periodId,
          totalDebits: 0,
          totalCredits: 0,
        }),
        makeBalance({ accountId: 'acc-exp-active', periodId, totalDebits: 2000, totalCredits: 0 }),
      ]);

      const result = await incomeStatementUseCase.execute(userId, periodId);

      expect(result.income).toEqual([
        { accountId: 'acc-inc-inactive-with-mov', name: 'Old Service Income', amount: 5000 },
      ]);
      expect(result.income.some((i: any) => i.accountId === 'acc-inc-inactive-zero')).toBe(false);
      expect(result.expenses).toEqual([
        { accountId: 'acc-exp-active', name: 'Rent Expense', amount: 2000 },
      ]);
      expect(result.totalIncome).toBe(5000);
      expect(result.totalExpenses).toBe(2000);
      expect(result.netProfit).toBe(3000);
    });
  });
});
