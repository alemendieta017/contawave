import { Test, TestingModule } from '@nestjs/testing';
import { GetCategoryStatisticsUseCase } from '@/reports/application/use-cases/get-category-statistics.use-case';
import { ReportsQueryPort } from '@/reports/application/ports/reports-query.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('GetCategoryStatisticsUseCase Timezone handling tests', () => {
  let useCase: GetCategoryStatisticsUseCase;
  let reportsQueryMock: jest.Mocked<ReportsQueryPort>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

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
        GetCategoryStatisticsUseCase,
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
        {
          provide: ReportsQueryPort,
          useValue: reportsQueryMock,
        },
      ],
    }).compile();

    useCase = module.get<GetCategoryStatisticsUseCase>(GetCategoryStatisticsUseCase);
  });

  it('should use default UTC limits when no timezoneOffset is provided', async () => {
    const userId = 'user-uuid';
    const period = '2026-06';
    const type = 'EXPENSE' as const;

    await useCase.execute(userId, period, type);

    expect(reportsQueryMock.sumCategoryEntries).toHaveBeenCalledWith(
      userId,
      '2026-06-01',
      '2026-06-30',
      'EXPENSE',
      'DEBIT',
    );
  });

  it('should shift UTC limits forward for positive timezoneOffset (e.g. UTC-4 / America/Asuncion)', async () => {
    const userId = 'user-uuid';
    const period = '2026-06';
    const type = 'EXPENSE' as const;
    const timezoneOffset = 240;

    await useCase.execute(userId, period, type, timezoneOffset);

    expect(reportsQueryMock.sumCategoryEntries).toHaveBeenCalledWith(
      userId,
      '2026-06-01',
      '2026-06-30',
      'EXPENSE',
      'DEBIT',
    );
  });

  it('should shift UTC limits backward for negative timezoneOffset (e.g. UTC+2 / Europe/Paris)', async () => {
    const userId = 'user-uuid';
    const period = '2026-06';
    const type = 'EXPENSE' as const;
    const timezoneOffset = -120;

    await useCase.execute(userId, period, type, timezoneOffset);

    expect(reportsQueryMock.sumCategoryEntries).toHaveBeenCalledWith(
      userId,
      '2026-06-01',
      '2026-06-30',
      'EXPENSE',
      'DEBIT',
    );
  });
});
