import { seedYearPeriodsAndBudgets } from '@/periods/application/helpers/period-seeding.helper';
import { PeriodBalanceQueryPort } from '@/periods/application/ports/period-balance-query.port';
import { Period } from '@/periods/domain/models/period.model';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';

describe('period-seeding.helper', () => {
  const userId = 'user-seed-1';
  let periodRepoMock: jest.Mocked<PeriodRepository>;
  let queryPortMock: jest.Mocked<PeriodBalanceQueryPort>;

  beforeEach(() => {
    periodRepoMock = {
      findByIdAndUser: jest.fn(),
      findByUserAndName: jest.fn(),
      findLatestPriorByName: jest.fn(),
      findLatestBeforeStartDate: jest.fn(),
      findAllByUserOrdered: jest.fn(),
      save: jest.fn(),
      saveMany: jest.fn(async (periods: Period[]) =>
        periods.map(
          (p, idx) =>
            new Period(`p-${idx + 1}`, p.userId, p.name, p.startDate, p.endDate, p.status),
        ),
      ),
    };

    queryPortMock = {
      findUserAccounts: jest.fn(),
      ensureDefaultBudget: jest.fn(),
      ensureDefaultBudgets: jest.fn().mockResolvedValue(undefined),
    };
  });

  it('creates all 12 monthly periods (including leap-year Feb 29) and 12 friendly budgets when none exist', async () => {
    periodRepoMock.findAllByUserOrdered.mockResolvedValue([]);

    await seedYearPeriodsAndBudgets(periodRepoMock, queryPortMock, userId, 2024);

    expect(periodRepoMock.saveMany).toHaveBeenCalledTimes(1);
    const created = periodRepoMock.saveMany.mock.calls[0][0];
    expect(created).toHaveLength(12);
    expect(created[0]).toMatchObject({
      userId,
      name: '2024-01',
      startDate: '2024-01-01',
      endDate: '2024-01-31',
      status: 'OPEN',
    });
    expect(created[1]).toMatchObject({
      name: '2024-02',
      startDate: '2024-02-01',
      endDate: '2024-02-29',
    });
    expect(created[11]).toMatchObject({
      name: '2024-12',
      startDate: '2024-12-01',
      endDate: '2024-12-31',
    });

    expect(queryPortMock.ensureDefaultBudgets).toHaveBeenCalledTimes(1);
    const budgetEntries = queryPortMock.ensureDefaultBudgets.mock.calls[0][1];
    expect(budgetEntries).toHaveLength(12);
    expect(budgetEntries[0]).toEqual({ periodId: 'p-1', name: 'Enero 2024' });
    expect(budgetEntries[11]).toEqual({ periodId: 'p-12', name: 'Diciembre 2024' });
  });

  it('creates only missing months for the target year while ensuring budgets for all 12 months', async () => {
    const existingJan = new Period(
      'existing-jan',
      userId,
      '2026-01',
      '2026-01-01',
      '2026-01-31',
      'CLOSED',
    );
    const otherYear = new Period(
      'other-year',
      userId,
      '2025-12',
      '2025-12-01',
      '2025-12-31',
      'CLOSED',
    );
    periodRepoMock.findAllByUserOrdered.mockResolvedValue([otherYear, existingJan]);

    await seedYearPeriodsAndBudgets(periodRepoMock, queryPortMock, userId, 2026);

    expect(periodRepoMock.saveMany).toHaveBeenCalledTimes(1);
    const created = periodRepoMock.saveMany.mock.calls[0][0];
    expect(created).toHaveLength(11);
    expect(created.map((p) => p.name)).not.toContain('2026-01');
    expect(created[0]).toMatchObject({ name: '2026-02', endDate: '2026-02-28' });

    const budgetEntries = queryPortMock.ensureDefaultBudgets.mock.calls[0][1];
    expect(budgetEntries).toHaveLength(12);
    expect(budgetEntries[0]).toEqual({ periodId: 'existing-jan', name: 'Enero 2026' });
  });

  it('skips saveMany when all 12 months already exist', async () => {
    const fullYear = Array.from({ length: 12 }, (_, m) => {
      const name = `2026-${String(m + 1).padStart(2, '0')}`;
      return new Period(`id-${name}`, userId, name, `${name}-01`, `${name}-28`, 'OPEN');
    });
    periodRepoMock.findAllByUserOrdered.mockResolvedValue(fullYear);

    await seedYearPeriodsAndBudgets(periodRepoMock, queryPortMock, userId, 2026);

    expect(periodRepoMock.saveMany).not.toHaveBeenCalled();
    expect(queryPortMock.ensureDefaultBudgets).toHaveBeenCalledTimes(1);
  });
});
