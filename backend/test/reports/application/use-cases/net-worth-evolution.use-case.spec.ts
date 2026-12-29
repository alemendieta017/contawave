import { NetWorthEvolutionUseCase } from '@/reports/application/use-cases/net-worth-evolution.use-case';
import { ReportsQueryPort } from '@/reports/application/ports/reports-query.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('NetWorthEvolutionUseCase', () => {
  let useCase: NetWorthEvolutionUseCase;
  let reportsQueryMock: jest.Mocked<Pick<ReportsQueryPort, 'getNetWorthHistory'>>;

  beforeEach(() => {
    reportsQueryMock = {
      getNetWorthHistory: jest.fn().mockResolvedValue([]),
    };

    useCase = new NetWorthEvolutionUseCase(reportsQueryMock as unknown as ReportsQueryPort);
  });

  it('rejects malformed startPeriod/endPeriod or inverted date range', async () => {
    await expect(useCase.execute('user-1', { startPeriod: '2026/01' })).rejects.toThrow(
      DomainValidationException,
    );
    await expect(useCase.execute('user-1', { endPeriod: '2026-00' })).rejects.toThrow(
      DomainValidationException,
    );
    await expect(
      useCase.execute('user-1', { startPeriod: '2026-08', endPeriod: '2026-02' }),
    ).rejects.toThrow(DomainValidationException);
  });

  it('returns zeroed summary when history is empty', async () => {
    const result = await useCase.execute('user-1');

    expect(result).toEqual({
      history: [],
      latest: { assets: 0, liabilities: 0, netWorth: 0 },
      change12Months: 0,
      changePercentage: 0,
    });
  });

  it('uses 12-period lookback index when more than 12 months exist', async () => {
    // 14 points: index 0..13; priorIndex = max(0, 14 - 1 - 12) = 1
    const rows = Array.from({ length: 14 }, (_, idx) => ({
      period: `2025-${String(idx + 1).padStart(2, '0')}`,
      date: `2025-${String(idx + 1).padStart(2, '0')}-28`,
      assets: 1000 + idx * 100,
      liabilities: 200,
    }));
    reportsQueryMock.getNetWorthHistory.mockResolvedValue(rows);

    const result = await useCase.execute('user-1', {
      startPeriod: '2025-01',
      endPeriod: '2026-02',
    });

    // index 1 netWorth = 1100 - 200 = 900; index 13 netWorth = 2300 - 200 = 2100
    expect(result.latest).toEqual({ assets: 2300, liabilities: 200, netWorth: 2100 });
    expect(result.change12Months).toBe(1200);
    expect(result.changePercentage).toBeCloseTo(133.33, 2);
  });

  it('handles zero and negative prior netWorth baselines safely for changePercentage', async () => {
    reportsQueryMock.getNetWorthHistory.mockResolvedValueOnce([
      { period: '2026-01', date: '2026-01-31', assets: 100, liabilities: 100 }, // 0
      { period: '2026-02', date: '2026-02-28', assets: 500, liabilities: 100 }, // +400
    ]);
    const positiveFromZero = await useCase.execute('user-1');
    expect(positiveFromZero.change12Months).toBe(400);
    expect(positiveFromZero.changePercentage).toBe(100);

    reportsQueryMock.getNetWorthHistory.mockResolvedValueOnce([
      { period: '2026-01', date: '2026-01-31', assets: 100, liabilities: 100 }, // 0
      { period: '2026-02', date: '2026-02-28', assets: 100, liabilities: 300 }, // -200
    ]);
    const negativeFromZero = await useCase.execute('user-1');
    expect(negativeFromZero.change12Months).toBe(-200);
    expect(negativeFromZero.changePercentage).toBe(-100);

    reportsQueryMock.getNetWorthHistory.mockResolvedValueOnce([
      { period: '2026-01', date: '2026-01-31', assets: 100, liabilities: 300 }, // -200
      { period: '2026-02', date: '2026-02-28', assets: 300, liabilities: 200 }, // +100
    ]);
    const recoveryFromNegative = await useCase.execute('user-1');
    expect(recoveryFromNegative.change12Months).toBe(300);
    expect(recoveryFromNegative.changePercentage).toBe(150);
  });
});
