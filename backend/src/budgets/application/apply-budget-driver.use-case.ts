import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '../../shared/domain/exceptions/domain.exception';
import { BudgetEnvelope, BudgetItem, IBudgetDriverApplyParams } from '../domain/budget.model';
import { BudgetRepository } from '../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort } from './ports/budget-analytics-query.port';

@Injectable()
export class ApplyBudgetDriverUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  private shiftYear(dateStr: string, years = -1): string {
    const d = new Date(dateStr + 'T00:00:00Z');
    d.setUTCFullYear(d.getUTCFullYear() + years);
    return d.toISOString().substring(0, 10);
  }

  async execute(
    userId: string,
    params: IBudgetDriverApplyParams,
  ): Promise<{ success: boolean; accountId: string; monthlyAmounts: Record<string, number> }> {
    const { accountId, subRowId, driverType, annualTotal, growthPercentage, sourcePeriodId } =
      params;

    return this.transactionManager.runInTransaction(async () => {
      const periods = await this.analyticsQuery.findAllPeriodsByUser(userId, 'startDate');
      if (periods.length === 0) {
        throw new DomainValidationException(
          'No periods available in fiscal year for driver application.',
        );
      }

      const monthlyAmounts: Record<string, number> = {};

      if (driverType === 'FLAT_PRORATE') {
        const total = annualTotal ?? 0;
        const perPeriod = Math.floor((total / periods.length) * 100) / 100;
        const remainder = Number((total - perPeriod * periods.length).toFixed(2));

        for (let i = 0; i < periods.length; i++) {
          const p = periods[i];
          const val =
            i === periods.length - 1 ? Number((perPeriod + remainder).toFixed(2)) : perPeriod;
          monthlyAmounts[p.id] = Math.max(0, val);
        }
      } else if (driverType === 'FORWARD_FILL') {
        if (!sourcePeriodId) {
          throw new DomainValidationException(
            'Source period ID is required for FORWARD_FILL driver.',
          );
        }

        const sourceBudget = await this.budgetRepository.findByUserAndPeriodId(
          userId,
          sourcePeriodId,
          { includeItems: true },
        );

        const sourceItem = (sourceBudget?.items || []).find(
          (it) =>
            it.accountId === accountId && (subRowId ? it.subRowId === subRowId : !it.subRowId),
        );
        const fillAmount = sourceItem ? Number(sourceItem.amount) : 0;

        const sourceIdx = periods.findIndex((p) => p.id === sourcePeriodId);
        const targetPeriods = sourceIdx >= 0 ? periods.slice(sourceIdx) : periods;

        for (const p of targetPeriods) {
          monthlyAmounts[p.id] = fillAmount;
        }
      } else if (driverType === 'PERCENTAGE_GROWTH') {
        if (!sourcePeriodId) {
          throw new DomainValidationException(
            'Source period ID is required for PERCENTAGE_GROWTH driver.',
          );
        }

        const growthRate = (growthPercentage || 0) / 100;

        const sourceBudget = await this.budgetRepository.findByUserAndPeriodId(
          userId,
          sourcePeriodId,
          { includeItems: true },
        );

        const sourceItem = (sourceBudget?.items || []).find(
          (it) =>
            it.accountId === accountId && (subRowId ? it.subRowId === subRowId : !it.subRowId),
        );
        const baseAmount = sourceItem ? Number(sourceItem.amount) : 0;

        const sourceIdx = periods.findIndex((p) => p.id === sourcePeriodId);
        const targetPeriods = sourceIdx >= 0 ? periods.slice(sourceIdx) : periods;

        let currentVal = baseAmount;
        for (let i = 0; i < targetPeriods.length; i++) {
          const p = targetPeriods[i];
          monthlyAmounts[p.id] = Number(currentVal.toFixed(2));
          currentVal = currentVal * (1 + growthRate);
        }
      } else if (driverType === 'WEIGHTED_HISTORICAL' || driverType === 'PRIOR_YEAR_ACTUAL') {
        const account = await this.analyticsQuery.findUserAccountById(userId, accountId);
        const firstPeriod = periods[0];
        const lastPeriod = periods[periods.length - 1];
        const priorYearStart = this.shiftYear(firstPeriod?.startDate || '2025-01-01', -1);
        const priorYearEnd = this.shiftYear(lastPeriod?.endDate || '2025-12-31', -1);

        const priorEntries = await this.analyticsQuery.getAccountJournalEntriesInDateRange(
          userId,
          accountId,
          priorYearStart,
          priorYearEnd,
        );

        const periodActuals: Record<string, number> = {};
        let totalPriorActual = 0;

        for (let i = 0; i < periods.length; i++) {
          const p = periods[i];
          const pPriorStart = this.shiftYear(p.startDate, -1);
          const pPriorEnd = this.shiftYear(p.endDate, -1);

          const matchingEntries = priorEntries.filter((entry) => {
            const txDate = entry.accountingDate;
            return txDate && txDate >= pPriorStart && txDate <= pPriorEnd;
          });

          let net = 0;
          for (const entry of matchingEntries) {
            const debit = entry.entryType === 'DEBIT' ? Number(entry.amount) : 0;
            const credit = entry.entryType === 'CREDIT' ? Number(entry.amount) : 0;
            net += account?.type === 'INCOME' ? credit - debit : debit - credit;
          }

          const nonNegNet = Math.max(0, net);
          periodActuals[p.id] = nonNegNet;
          totalPriorActual += nonNegNet;
        }

        if (driverType === 'WEIGHTED_HISTORICAL') {
          const targetTotal = annualTotal ?? 0;
          for (let i = 0; i < periods.length; i++) {
            const p = periods[i];
            const weight =
              totalPriorActual > 0
                ? (periodActuals[p.id] || 0) / totalPriorActual
                : 1 / periods.length;
            monthlyAmounts[p.id] = Number((targetTotal * weight).toFixed(2));
          }
        } else {
          // PRIOR_YEAR_ACTUAL
          const mult = 1 + (growthPercentage || 0) / 100;
          for (let i = 0; i < periods.length; i++) {
            const p = periods[i];
            const actualVal = Math.max(0, periodActuals[p.id] || 0);
            monthlyAmounts[p.id] = Number((actualVal * mult).toFixed(2));
          }
        }
      }

      // Persist monthly amounts to database
      for (const [periodId, amount] of Object.entries(monthlyAmounts)) {
        let budget = await this.budgetRepository.findByUserAndPeriodId(userId, periodId, {
          includeItems: true,
        });

        if (!budget) {
          const periodObj = periods.find((p) => p.id === periodId);
          budget = await this.budgetRepository.saveEnvelope(
            new BudgetEnvelope(undefined, userId, periodId, periodObj?.name || 'Presupuesto', []),
          );
        }

        let item = (budget.items || []).find(
          (it) =>
            it.accountId === accountId && (subRowId ? it.subRowId === subRowId : !it.subRowId),
        );
        if (item) {
          item.amount = amount;
        } else {
          item = new BudgetItem(undefined, budget.id!, accountId, amount, subRowId || null);
        }
        await this.budgetRepository.saveItem(item);
      }

      return {
        success: true,
        accountId,
        monthlyAmounts,
      };
    });
  }
}
