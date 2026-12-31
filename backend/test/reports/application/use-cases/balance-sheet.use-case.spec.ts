import { BalanceSheetUseCase } from '@/reports/application/use-cases/balance-sheet.use-case';
import {
  ReportAccountRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
} from '@/reports/application/ports/reports-query.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('BalanceSheetUseCase', () => {
  let useCase: BalanceSheetUseCase;
  let reportsQueryMock: jest.Mocked<ReportsQueryPort>;

  const makeAccount = (overrides: Partial<ReportAccountRecord> = {}): ReportAccountRecord => ({
    id: 'acc-1',
    userId: 'user-1',
    name: 'Efectivo',
    parentId: null,
    type: 'ASSET',
    status: 'ACTIVE',
    isCashOrBank: true,
    systemRole: null,
    isControlAccount: false,
    controlType: null,
    ...overrides,
  });

  const samplePeriod: ReportPeriodRecord = {
    id: 'p-2026-06',
    userId: 'user-1',
    name: '2026-06',
    startDate: '2026-06-01',
    endDate: '2026-06-30',
    status: 'OPEN',
  };

  beforeEach(() => {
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

    useCase = new BalanceSheetUseCase(reportsQueryMock);
  });

  describe('input validation', () => {
    it('rejects invalid mode, missing periodId, missing date, and empty periodIds', async () => {
      await expect(useCase.execute('user-1', { mode: 'invalid' as 'period' })).rejects.toThrow(
        DomainValidationException,
      );

      await expect(useCase.execute('user-1', { mode: 'period' })).rejects.toThrow(
        DomainValidationException,
      );

      await expect(useCase.execute('user-1', { mode: 'date' })).rejects.toThrow(
        DomainValidationException,
      );

      await expect(
        useCase.execute('user-1', { mode: 'comparative', periodIds: [] }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('throws EntityNotFoundException when period or comparative periods do not exist', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(null);
      await expect(
        useCase.execute('user-1', { mode: 'period', periodId: 'p-missing' }),
      ).rejects.toThrow(EntityNotFoundException);

      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([samplePeriod]);
      await expect(
        useCase.execute('user-1', {
          mode: 'comparative',
          periodIds: ['p-2026-06', 'p-2026-07'],
        }),
      ).rejects.toThrow(EntityNotFoundException);
    });
  });

  describe('period mode', () => {
    it('collapses deep hierarchies by depth, omits zero-balance inactive accounts, and attaches sorted contactBreakdown', async () => {
      reportsQueryMock.findPeriodByIdOrName.mockResolvedValue(samplePeriod);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'a-root', name: 'Activos Corrientes', parentId: null }),
        makeAccount({ id: 'a-cash', name: 'Banco', parentId: 'a-root' }),
        makeAccount({
          id: 'a-cxc',
          name: 'Cuentas por Cobrar',
          parentId: 'a-root',
          isControlAccount: true,
          isCashOrBank: false,
        }),
        makeAccount({ id: 'a-inactive-zero', name: 'Caja Vieja', status: 'INACTIVE' }),
        makeAccount({ id: 'a-inactive-bal', name: 'Fondo Cerrado', status: 'INACTIVE' }),
        makeAccount({ id: 'l-card', name: 'Tarjeta', type: 'LIABILITY', isCashOrBank: false }),
      ]);

      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        {
          accountId: 'a-cash',
          periodId: 'p-2026-06',
          openingBalance: 1000,
          totalDebits: 500,
          totalCredits: 0,
          closingBalance: 1500,
        },
        {
          accountId: 'a-cxc',
          periodId: 'p-2026-06',
          openingBalance: 0,
          totalDebits: 800,
          totalCredits: 0,
          closingBalance: 800,
        },
        {
          accountId: 'a-inactive-bal',
          periodId: 'p-2026-06',
          openingBalance: 200,
          totalDebits: 0,
          totalCredits: 0,
          closingBalance: 200,
        },
        {
          accountId: 'l-card',
          periodId: 'p-2026-06',
          openingBalance: 0,
          totalDebits: 0,
          totalCredits: 500,
          closingBalance: 500,
        },
      ]);

      reportsQueryMock.findCommitmentsForBreakdown.mockResolvedValue([
        {
          contactId: 'c-1',
          contactName: 'Juan',
          controlAccountId: 'a-cxc',
          initialAccountingDate: '2026-06-05',
          installments: [
            {
              amount: 500,
              dueDate: null,
              settlements: [{ amount: 200, settledAt: '2026-06-15' }],
            },
          ],
        },
        {
          contactId: 'c-2',
          contactName: 'María',
          controlAccountId: 'a-cxc',
          initialAccountingDate: '2026-06-10',
          installments: [
            {
              amount: 500,
              dueDate: '2026-06-25',
              settlements: [{ amount: 100, settledAt: '2026-07-05' }], // after cutoff 2026-06-30
            },
          ],
        },
        {
          contactId: 'c-future',
          contactName: 'Futuro',
          controlAccountId: 'a-cxc',
          initialAccountingDate: '2026-07-01', // excluded by cutoff
          installments: [{ amount: 999, dueDate: '2026-07-10', settlements: [] }],
        },
      ]);

      // Depth = 1 collapses a-cash + a-cxc into a-root
      const depth1Res = (await useCase.execute('user-1', {
        mode: 'period',
        periodId: 'p-2026-06',
        depth: 1,
      })) as any;

      expect(depth1Res.assets).toEqual([
        {
          accountId: 'a-root',
          name: 'Activos Corrientes',
          balance: 2300,
          contactBreakdown: [
            { contactId: 'c-2', contactName: 'María', amount: 500, hasNoDate: false },
            { contactId: 'c-1', contactName: 'Juan', amount: 300, hasNoDate: true },
          ],
        },
        {
          accountId: 'a-inactive-bal',
          name: 'Fondo Cerrado',
          balance: 200,
        },
      ]);
      expect(depth1Res.totalAssets).toBe(2500);
      expect(depth1Res.totalLiabilities).toBe(500);
      expect(depth1Res.netWorth).toBe(2000);
      expect(depth1Res.balanced).toBe(true);
    });
  });

  describe('date mode', () => {
    const accounts = [
      makeAccount({ id: 'a-cash', name: 'Caja', type: 'ASSET' }),
      makeAccount({ id: 'l-loan', name: 'Préstamo', type: 'LIABILITY', isCashOrBank: false }),
    ];

    beforeEach(() => {
      reportsQueryMock.findUserAccounts.mockResolvedValue(accounts);
    });

    it('uses currentPeriod openingBalance plus journal entries in [startDate, date]', async () => {
      reportsQueryMock.findPeriodContainingDate.mockResolvedValue(samplePeriod);
      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        {
          accountId: 'a-cash',
          periodId: 'p-2026-06',
          openingBalance: 1000,
          totalDebits: 0,
          totalCredits: 0,
          closingBalance: 1000,
        },
        {
          accountId: 'l-loan',
          periodId: 'p-2026-06',
          openingBalance: 400,
          totalDebits: 0,
          totalCredits: 0,
          closingBalance: 400,
        },
      ]);
      reportsQueryMock.sumJournalEntriesByAccountAndType.mockResolvedValue([
        { accountId: 'a-cash', entryType: 'DEBIT', total: 300 },
        { accountId: 'a-cash', entryType: 'CREDIT', total: 50 },
        { accountId: 'l-loan', entryType: 'DEBIT', total: 100 },
      ]);

      const res = (await useCase.execute('user-1', {
        mode: 'date',
        date: '2026-06-15',
      })) as any;

      expect(reportsQueryMock.sumJournalEntriesByAccountAndType).toHaveBeenCalledWith('user-1', {
        startDate: '2026-06-01',
        endDate: '2026-06-15',
      });
      expect(res.totalAssets).toBe(1250);
      expect(res.totalLiabilities).toBe(300);
      expect(res.netWorth).toBe(950);
    });

    it('falls back to latestPriorPeriod closingBalance plus entries after its endDate', async () => {
      reportsQueryMock.findPeriodContainingDate.mockResolvedValue(null);
      reportsQueryMock.findLatestPeriodBeforeDate.mockResolvedValue({
        ...samplePeriod,
        id: 'p-2026-05',
        name: '2026-05',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
      });
      reportsQueryMock.findAccountPeriodBalances.mockResolvedValue([
        {
          accountId: 'a-cash',
          periodId: 'p-2026-05',
          openingBalance: 500,
          totalDebits: 500,
          totalCredits: 0,
          closingBalance: 1000,
        },
      ]);
      reportsQueryMock.sumJournalEntriesByAccountAndType.mockResolvedValue([
        { accountId: 'a-cash', entryType: 'DEBIT', total: 200 },
        { accountId: 'l-loan', entryType: 'CREDIT', total: 200 },
      ]);

      const res = (await useCase.execute('user-1', {
        mode: 'date',
        date: '2026-06-10',
      })) as any;

      expect(reportsQueryMock.sumJournalEntriesByAccountAndType).toHaveBeenCalledWith('user-1', {
        exclusiveStartDate: '2026-05-31',
        endDate: '2026-06-10',
      });
      expect(res.totalAssets).toBe(1200);
      expect(res.totalLiabilities).toBe(200);
      expect(res.netWorth).toBe(1000);
    });

    it('falls back to summing all entries <= date when no periods exist at all', async () => {
      reportsQueryMock.findPeriodContainingDate.mockResolvedValue(null);
      reportsQueryMock.findLatestPeriodBeforeDate.mockResolvedValue(null);
      reportsQueryMock.sumJournalEntriesByAccountAndType.mockResolvedValue([
        { accountId: 'a-cash', entryType: 'DEBIT', total: 600 },
        { accountId: 'a-cash', entryType: 'CREDIT', total: 100 },
        { accountId: 'l-loan', entryType: 'CREDIT', total: 150 },
      ]);

      const res = (await useCase.execute('user-1', {
        mode: 'date',
        date: '2026-06-10',
      })) as any;

      expect(reportsQueryMock.sumJournalEntriesByAccountAndType).toHaveBeenCalledWith('user-1', {
        endDate: '2026-06-10',
      });
      expect(res.totalAssets).toBe(500);
      expect(res.totalLiabilities).toBe(150);
      expect(res.netWorth).toBe(350);
    });
  });

  describe('comparative mode', () => {
    it('sorts periods chronologically and merges assets/liabilities across periods', async () => {
      const pMay: ReportPeriodRecord = {
        id: 'p-may',
        userId: 'user-1',
        name: '2026-05',
        startDate: '2026-05-01',
        endDate: '2026-05-31',
        status: 'CLOSED',
      };
      const pJun: ReportPeriodRecord = {
        id: 'p-jun',
        userId: 'user-1',
        name: '2026-06',
        startDate: '2026-06-01',
        endDate: '2026-06-30',
        status: 'OPEN',
      };

      // Return unsorted to verify chronological sorting
      reportsQueryMock.findPeriodsByIdsOrNames.mockResolvedValue([pJun, pMay]);
      reportsQueryMock.findUserAccounts.mockResolvedValue([
        makeAccount({ id: 'a-cash', name: 'Caja', type: 'ASSET' }),
        makeAccount({ id: 'a-inv', name: 'Plazo Fijo', type: 'ASSET', status: 'INACTIVE' }),
        makeAccount({ id: 'l-1', name: 'Deuda', type: 'LIABILITY', isCashOrBank: false }),
      ]);
      reportsQueryMock.findAccountPeriodBalances.mockImplementation(async (periodId: string) => {
        if (periodId === 'p-may') {
          return [
            {
              accountId: 'a-cash',
              periodId: 'p-may',
              openingBalance: 0,
              totalDebits: 1000,
              totalCredits: 0,
              closingBalance: 1000,
            },
            {
              accountId: 'l-1',
              periodId: 'p-may',
              openingBalance: 0,
              totalDebits: 0,
              totalCredits: 200,
              closingBalance: 200,
            },
          ];
        }
        return [
          {
            accountId: 'a-cash',
            periodId: 'p-jun',
            openingBalance: 1000,
            totalDebits: 500,
            totalCredits: 0,
            closingBalance: 1500,
          },
          {
            accountId: 'a-inv',
            periodId: 'p-jun',
            openingBalance: 0,
            totalDebits: 300,
            totalCredits: 0,
            closingBalance: 300,
          },
        ];
      });

      const res = (await useCase.execute('user-1', {
        mode: 'comparative',
        periodIds: ['p-jun', 'p-may'],
      })) as any;

      expect(res.periods).toEqual(['2026-05', '2026-06']);
      expect(res.assets).toEqual([
        { accountId: 'a-cash', name: 'Caja', balances: [1000, 1500] },
        { accountId: 'a-inv', name: 'Plazo Fijo', balances: [0, 300] },
      ]);
      expect(res.liabilities).toEqual([{ accountId: 'l-1', name: 'Deuda', balances: [200, 0] }]);
      expect(res.totalAssets).toEqual([1000, 1800]);
      expect(res.totalLiabilities).toEqual([200, 0]);
      expect(res.netWorth).toEqual([800, 1800]);
    });
  });
});
