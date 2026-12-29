import { UpdatePeriodRequestSchema } from '@sistema-contable/shared';
import { FRIENDLY_MONTH_NAMES } from '../../../shared/domain/utils/date.utils';
import { Period } from '../../domain/models/period.model';
import { PeriodRepository } from '../../domain/repositories/period.repository';
import { DefaultBudgetEntry, PeriodBalanceQueryPort } from '../ports/period-balance-query.port';

export async function seedYearPeriodsAndBudgets(
  periodRepository: PeriodRepository,
  periodBalanceQuery: PeriodBalanceQueryPort,
  userId: string,
  year: number,
): Promise<void> {
  const monthNames = Array.from(
    { length: 12 },
    (_, m) => `${year}-${String(m + 1).padStart(2, '0')}`,
  );

  const existingPeriods = await periodRepository.findAllByUserOrdered(userId);
  const periodByName = new Map(
    existingPeriods.filter((p) => p.name.startsWith(`${year}-`)).map((p) => [p.name, p]),
  );

  const periodsToCreate: Period[] = [];
  for (let m = 0; m < 12; m++) {
    const periodName = monthNames[m];
    if (!periodByName.has(periodName)) {
      const startDate = `${periodName}-01`;
      const endDate = new Date(Date.UTC(year, m + 1, 0)).toISOString().split('T')[0];
      periodsToCreate.push(
        new Period(
          undefined,
          userId,
          periodName,
          startDate,
          endDate,
          UpdatePeriodRequestSchema.shape.status.enum.OPEN,
        ),
      );
    }
  }

  if (periodsToCreate.length > 0) {
    const savedPeriods = await periodRepository.saveMany(periodsToCreate);
    for (const savedPeriod of savedPeriods) {
      periodByName.set(savedPeriod.name, savedPeriod);
    }
  }

  const budgetEntries: DefaultBudgetEntry[] = [];
  for (let m = 0; m < 12; m++) {
    const period = periodByName.get(monthNames[m]);
    if (period?.id) {
      budgetEntries.push({
        periodId: period.id,
        name: `${FRIENDLY_MONTH_NAMES[m]} ${year}`,
      });
    }
  }

  if (budgetEntries.length > 0) {
    await periodBalanceQuery.ensureDefaultBudgets(userId, budgetEntries);
  }
}
