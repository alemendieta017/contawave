import {
  formatIsoDate,
  resolveForecastPeriods,
} from '@/reports/application/helpers/forecast-periods.helper';
import { ReportsQueryPort } from '@/reports/application/ports/reports-query.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('forecast-periods.helper', () => {
  const createReportsQueryMock = () => ({
    findLatestClosedPeriod: jest.fn().mockResolvedValue(null),
    findPeriodByIdOrName: jest.fn().mockResolvedValue(null),
    findAllPeriodsOrdered: jest.fn().mockResolvedValue([]),
    findPeriodByStartOrName: jest.fn().mockResolvedValue(null),
    findPeriodsByIdsOrNames: jest.fn().mockResolvedValue([]),
    ensureMonthlyPeriods: jest.fn().mockResolvedValue([]),
  });

  it('formats ISO date in local YYYY-MM-DD', () => {
    expect(formatIsoDate(new Date(2026, 3, 7))).toBe('2026-04-07');
  });

  it('builds synthetic rolling periods from YYYY-MM fiscalYearId when none exist', async () => {
    const query = createReportsQueryMock();

    const result = await resolveForecastPeriods(query as unknown as ReportsQueryPort, {
      userId: 'user-1',
      fiscalYearId: '2026-02',
      rolling: true,
      currentDate: new Date(2026, 1, 15),
      monthsCount: 3,
      reuseStartPeriodOnFirstMonth: true,
    });

    expect(result.fiscalYearName).toBe('Rolling 3M (2026-02)');
    expect(result.todayStr).toBe('2026-02-15');
    expect(result.periods.map((p) => p.name)).toEqual(['2026-02', '2026-03', '2026-04']);
    expect(result.periods[0].__isSynthetic).toBe(true);
    expect(query.findPeriodByStartOrName).toHaveBeenCalledTimes(2);
  });

  it('uses persisted period on first month when reuseStartPeriodOnFirstMonth is false', async () => {
    const query = createReportsQueryMock();
    query.findLatestClosedPeriod.mockResolvedValue({
      id: 'p-closed',
      name: '2026-01',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      status: 'CLOSED',
      userId: 'user-1',
    });

    const result = await resolveForecastPeriods(query as unknown as ReportsQueryPort, {
      userId: 'user-1',
      rolling: true,
      currentDate: new Date(2026, 1, 10),
      monthsCount: 2,
    });

    expect(result.periods[0].id).toBe('p-closed');
    expect(query.findPeriodByStartOrName).toHaveBeenCalledTimes(2);
  });

  it('throws EntityNotFoundException when explicit non-YYYY-MM fiscalYearId is missing in rolling mode', async () => {
    const query = createReportsQueryMock();

    await expect(
      resolveForecastPeriods(query as unknown as ReportsQueryPort, {
        userId: 'user-1',
        fiscalYearId: 'non-existent',
        rolling: true,
        monthsCount: 3,
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('ensures 12 calendar year periods when rolling is false', async () => {
    const query = createReportsQueryMock();
    query.ensureMonthlyPeriods.mockImplementation(async (_u: string, names: string[]) =>
      names.map((name) => ({
        id: `id-${name}`,
        name,
        startDate: `${name}-01`,
        endDate: `${name}-28`,
        status: 'OPEN',
        userId: 'user-1',
      })),
    );

    const result = await resolveForecastPeriods(query as unknown as ReportsQueryPort, {
      userId: 'user-1',
      fiscalYearId: '2025',
      rolling: false,
      currentDate: new Date(2025, 5, 1),
      monthsCount: 12,
    });

    expect(result.fiscalYearName).toBe('Año Calendario 2025');
    expect(result.periods).toHaveLength(12);
    expect(result.periods[0].name).toBe('2025-01');
    expect(result.periods[11].name).toBe('2025-12');
    expect(query.ensureMonthlyPeriods).toHaveBeenCalledTimes(1);
  });

  it('reads calendar year periods without persisting missing ones when readOnlyCalendarPeriods is true', async () => {
    const query = createReportsQueryMock();
    query.findPeriodsByIdsOrNames.mockResolvedValue([
      {
        id: 'p-2030-03',
        name: '2030-03',
        startDate: '2030-03-01',
        endDate: '2030-03-31',
        status: 'PLANNING',
        userId: 'user-1',
      },
    ]);

    const result = await resolveForecastPeriods(query as unknown as ReportsQueryPort, {
      userId: 'user-1',
      fiscalYearId: '2030',
      rolling: false,
      currentDate: new Date(2026, 5, 1),
      monthsCount: 12,
      readOnlyCalendarPeriods: true,
    });

    expect(result.fiscalYearName).toBe('Año Calendario 2030');
    expect(result.periods).toHaveLength(12);
    expect(query.ensureMonthlyPeriods).not.toHaveBeenCalled();
    expect(query.findPeriodsByIdsOrNames).toHaveBeenCalledWith(
      'user-1',
      Array.from({ length: 12 }, (_, i) => `2030-${String(i + 1).padStart(2, '0')}`),
    );
    expect(result.periods[0].name).toBe('2030-01');
    expect(result.periods[0].__isSynthetic).toBe(true);
    expect(result.periods[0].startDate).toBe('2030-01-01');
    expect(result.periods[0].endDate).toBe('2030-01-31');
    expect(result.periods[0].status).toBe('PLANNING');
    expect(result.periods[2].id).toBe('p-2030-03');
    expect(result.periods[2].__isSynthetic).toBeUndefined();
    expect(result.periods[11].name).toBe('2030-12');
    expect(result.periods[11].__isSynthetic).toBe(true);
  });
});
