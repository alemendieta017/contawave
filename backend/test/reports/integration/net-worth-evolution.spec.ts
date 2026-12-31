import { Test, TestingModule } from '@nestjs/testing';
import { NetWorthEvolutionUseCase } from '@/reports/application/use-cases/net-worth-evolution.use-case';
import { ReportsQueryPort } from '@/reports/application/ports/reports-query.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('Net Worth Evolution Integration Tests (US4 / SC-001)', () => {
  let useCase: NetWorthEvolutionUseCase;
  let reportsQueryMock: jest.Mocked<ReportsQueryPort>;

  const userId = 'user-test-uuid-1234';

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
        NetWorthEvolutionUseCase,
        {
          provide: ReportsQueryPort,
          useValue: reportsQueryMock,
        },
      ],
    }).compile();

    useCase = module.get<NetWorthEvolutionUseCase>(NetWorthEvolutionUseCase);
  });

  it('should return empty history and zeroes when user has no periods', async () => {
    reportsQueryMock.getNetWorthHistory.mockResolvedValue([]);

    const result = await useCase.execute(userId, {});

    expect(result).toEqual({
      history: [],
      latest: {
        assets: 0,
        liabilities: 0,
        netWorth: 0,
      },
      change12Months: 0,
      changePercentage: 0,
    });
  });

  it('should compute multi-month Net Worth time-series accurately from balance snapshots', async () => {
    reportsQueryMock.getNetWorthHistory.mockResolvedValue([
      {
        period: '2025-08',
        date: '2025-08-31',
        assets: 125000.0,
        liabilities: 45000.0,
      },
      {
        period: '2025-09',
        date: '2025-09-30',
        assets: 128000.0,
        liabilities: 44000.0,
      },
      {
        period: '2026-08',
        date: '2026-08-31',
        assets: 148000.0,
        liabilities: 38000.0,
      },
    ]);

    const result = await useCase.execute(userId, {});

    expect(result.history).toHaveLength(3);
    expect(result.history[0]).toEqual({
      period: '2025-08',
      date: '2025-08-31',
      assets: 125000.0,
      liabilities: 45000.0,
      netWorth: 80000.0,
    });
    expect(result.history[1]).toEqual({
      period: '2025-09',
      date: '2025-09-30',
      assets: 128000.0,
      liabilities: 44000.0,
      netWorth: 84000.0,
    });
    expect(result.history[2]).toEqual({
      period: '2026-08',
      date: '2026-08-31',
      assets: 148000.0,
      liabilities: 38000.0,
      netWorth: 110000.0,
    });

    expect(result.latest).toEqual({
      assets: 148000.0,
      liabilities: 38000.0,
      netWorth: 110000.0,
    });

    expect(result.change12Months).toBe(30000.0);
    expect(result.changePercentage).toBe(37.5);
  });

  it('should support startPeriod and endPeriod filtering', async () => {
    reportsQueryMock.getNetWorthHistory.mockResolvedValue([
      {
        period: '2026-01',
        date: '2026-01-31',
        assets: 50000,
        liabilities: 10000,
      },
    ]);

    const result = await useCase.execute(userId, {
      startPeriod: '2026-01',
      endPeriod: '2026-06',
    });

    expect(reportsQueryMock.getNetWorthHistory).toHaveBeenCalledWith(userId, '2026-01', '2026-06');
    expect(result.history).toHaveLength(1);
    expect(result.latest.netWorth).toBe(40000);
  });

  it('should reject invalid startPeriod or endPeriod format', async () => {
    await expect(useCase.execute(userId, { startPeriod: 'invalid-date' })).rejects.toThrow(
      DomainValidationException,
    );

    await expect(useCase.execute(userId, { endPeriod: '2026-13' })).rejects.toThrow(
      DomainValidationException,
    );

    await expect(
      useCase.execute(userId, { startPeriod: '2026-08', endPeriod: '2026-01' }),
    ).rejects.toThrow(DomainValidationException);
  });

  it('should execute in under 50ms for 36 simulated monthly periods (SC-001 Performance Benchmark)', async () => {
    const rawRows = Array.from({ length: 36 }, (_, i) => {
      const year = 2024 + Math.floor(i / 12);
      const month = String((i % 12) + 1).padStart(2, '0');
      const period = `${year}-${month}`;
      return {
        period,
        date: `${period}-28`,
        assets: 100000 + i * 2000,
        liabilities: 30000 - i * 500,
      };
    });

    reportsQueryMock.getNetWorthHistory.mockResolvedValue(rawRows);

    const startTime = performance.now();
    const result = await useCase.execute(userId, {});
    const duration = performance.now() - startTime;

    expect(duration).toBeLessThan(50);
    expect(result.history).toHaveLength(36);
    expect(result.latest.netWorth).toBe(100000 + 35 * 2000 - (30000 - 35 * 500));
  });
});
