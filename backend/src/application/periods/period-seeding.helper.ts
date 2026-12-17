import { EntityManager } from 'typeorm';
import { UpdatePeriodRequestSchema } from '@sistema-contable/shared';
import { PeriodEntity } from '../../infrastructure/database/entities/period.entity';
import { BudgetEntity } from '../../infrastructure/database/entities/budget.entity';
import { FRIENDLY_MONTH_NAMES } from '../../domain/common/date.utils';

export async function seedYearPeriodsAndBudgets(
  em: EntityManager,
  userId: string,
  year: number,
): Promise<void> {
  const monthNames = Array.from(
    { length: 12 },
    (_, m) => `${year}-${String(m + 1).padStart(2, '0')}`,
  );

  const existingPeriods = (await em.find(PeriodEntity, { where: { userId } })) || [];
  const periodByName = new Map(
    existingPeriods.filter((p) => p.name.startsWith(`${year}-`)).map((p) => [p.name, p]),
  );

  const periodsToCreate: PeriodEntity[] = [];
  for (let m = 0; m < 12; m++) {
    const periodName = monthNames[m];
    if (!periodByName.has(periodName)) {
      const startDate = `${periodName}-01`;
      const endDate = new Date(Date.UTC(year, m + 1, 0)).toISOString().split('T')[0];
      periodsToCreate.push(
        em.create(PeriodEntity, {
          userId,
          name: periodName,
          startDate,
          endDate,
          status: UpdatePeriodRequestSchema.shape.status.enum.OPEN,
        }),
      );
    }
  }

  if (periodsToCreate.length > 0) {
    const savedPeriods = await em.save(PeriodEntity, periodsToCreate);
    const list = Array.isArray(savedPeriods) ? savedPeriods : [savedPeriods];
    for (const savedPeriod of list) {
      periodByName.set(savedPeriod.name, savedPeriod);
    }
  }

  const existingBudgets = (await em.find(BudgetEntity, { where: { userId } })) || [];
  const budgetPeriodIds = new Set(existingBudgets.map((b) => b.periodId));

  const budgetsToCreate: BudgetEntity[] = [];
  for (let m = 0; m < 12; m++) {
    const period = periodByName.get(monthNames[m]);
    if (period && !budgetPeriodIds.has(period.id)) {
      budgetsToCreate.push(
        em.create(BudgetEntity, {
          userId,
          periodId: period.id,
          name: `${FRIENDLY_MONTH_NAMES[m]} ${year}`,
        }),
      );
      budgetPeriodIds.add(period.id);
    }
  }

  if (budgetsToCreate.length > 0) {
    await em.save(BudgetEntity, budgetsToCreate);
  }
}
