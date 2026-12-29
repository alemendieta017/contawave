import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import {
  BudgetEnvelope,
  BudgetItem,
  IBudgetDriverApplyParams,
} from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import {
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '../ports/budget-analytics-query.port';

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

  private findBudgetItem(
    items: BudgetItem[] | undefined,
    accountId: string,
    subRowId?: string | null,
  ): BudgetItem | undefined {
    return (items || []).find(
      (it) => it.accountId === accountId && (subRowId ? it.subRowId === subRowId : !it.subRowId),
    );
  }

  async execute(
    userId: string,
    params: IBudgetDriverApplyParams,
  ): Promise<{ success: boolean; accountId: string; monthlyAmounts: Record<string, number> }> {
    const { accountId, subRowId } = params;

    return this.transactionManager.runInTransaction(async () => {
      const periods = await this.analyticsQuery.findAllPeriodsByUser(userId, 'startDate');
      if (periods.length === 0) {
        throw new DomainValidationException(
          'No periods available in fiscal year for driver application.',
        );
      }

      const monthlyAmounts = await this.computeDriverAmounts(userId, periods, params);
      await this.persistMonthlyAmounts(userId, periods, accountId, subRowId, monthlyAmounts);

      return {
        success: true,
        accountId,
        monthlyAmounts,
      };
    });
  }

  private async computeDriverAmounts(
    userId: string,
    periods: BudgetPeriodSummary[],
    params: IBudgetDriverApplyParams,
  ): Promise<Record<string, number>> {
    const { accountId, subRowId, driverType, annualTotal, growthPercentage, sourcePeriodId } =
      params;

    if (driverType === 'FLAT_PRORATE') {
      return this.computeFlatProrate(periods, annualTotal ?? 0);
    }

    if (driverType === 'FORWARD_FILL' || driverType === 'PERCENTAGE_GROWTH') {
      return this.computeForwardProjection(
        userId,
        periods,
        accountId,
        subRowId,
        sourcePeriodId,
        driverType,
        growthPercentage,
      );
    }

    if (driverType === 'WEIGHTED_HISTORICAL' || driverType === 'PRIOR_YEAR_ACTUAL') {
      return this.computeHistoricalDriver(
        userId,
        periods,
        accountId,
        driverType,
        annualTotal,
        growthPercentage,
      );
    }

    return {};
  }

  private computeFlatProrate(
    periods: BudgetPeriodSummary[],
    total: number,
  ): Record<string, number> {
    const monthlyAmounts: Record<string, number> = {};
    const perPeriod = Math.floor((total / periods.length) * 100) / 100;
    const remainder = Number((total - perPeriod * periods.length).toFixed(2));

    for (let i = 0; i < periods.length; i++) {
      const p = periods[i];
      const val = i === periods.length - 1 ? Number((perPeriod + remainder).toFixed(2)) : perPeriod;
      monthlyAmounts[p.id] = Math.max(0, val);
    }
    return monthlyAmounts;
  }

  private async computeForwardProjection(
    userId: string,
    periods: BudgetPeriodSummary[],
    accountId: string,
    subRowId: string | null | undefined,
    sourcePeriodId: string | undefined,
    driverType: 'FORWARD_FILL' | 'PERCENTAGE_GROWTH',
    growthPercentage: number | undefined,
  ): Promise<Record<string, number>> {
    if (!sourcePeriodId) {
      throw new DomainValidationException(`Source period ID is required for ${driverType} driver.`);
    }

    const sourceBudget = await this.budgetRepository.findByUserAndPeriodId(userId, sourcePeriodId, {
      includeItems: true,
    });
    const sourceItem = this.findBudgetItem(sourceBudget?.items, accountId, subRowId);
    const baseAmount = sourceItem ? Number(sourceItem.amount) : 0;
    const sourceIdx = periods.findIndex((p) => p.id === sourcePeriodId);
    const targetPeriods = sourceIdx >= 0 ? periods.slice(sourceIdx) : periods;
    const monthlyAmounts: Record<string, number> = {};

    if (driverType === 'FORWARD_FILL') {
      for (const p of targetPeriods) {
        monthlyAmounts[p.id] = baseAmount;
      }
      return monthlyAmounts;
    }

    const growthRate = (growthPercentage || 0) / 100;
    let currentVal = baseAmount;
    for (const p of targetPeriods) {
      monthlyAmounts[p.id] = Number(currentVal.toFixed(2));
      currentVal = currentVal * (1 + growthRate);
    }
    return monthlyAmounts;
  }

  private async computeHistoricalDriver(
    userId: string,
    periods: BudgetPeriodSummary[],
    accountId: string,
    driverType: 'WEIGHTED_HISTORICAL' | 'PRIOR_YEAR_ACTUAL',
    annualTotal: number | undefined,
    growthPercentage: number | undefined,
  ): Promise<Record<string, number>> {
    const account = await this.analyticsQuery.findUserAccountById(userId, accountId);
    const priorYearStart = this.shiftYear(periods[0]?.startDate || '2025-01-01', -1);
    const priorYearEnd = this.shiftYear(periods[periods.length - 1]?.endDate || '2025-12-31', -1);
    const priorEntries = await this.analyticsQuery.getAccountJournalEntriesInDateRange(
      userId,
      accountId,
      priorYearStart,
      priorYearEnd,
    );

    const periodActuals: Record<string, number> = {};
    let totalPriorActual = 0;

    for (const p of periods) {
      const nonNegNet = this.sumPeriodPriorActual(
        priorEntries,
        this.shiftYear(p.startDate, -1),
        this.shiftYear(p.endDate, -1),
        account?.type === 'INCOME',
      );
      periodActuals[p.id] = nonNegNet;
      totalPriorActual += nonNegNet;
    }

    const monthlyAmounts: Record<string, number> = {};
    if (driverType === 'WEIGHTED_HISTORICAL') {
      const targetTotal = annualTotal ?? 0;
      for (const p of periods) {
        const weight =
          totalPriorActual > 0 ? (periodActuals[p.id] || 0) / totalPriorActual : 1 / periods.length;
        monthlyAmounts[p.id] = Number((targetTotal * weight).toFixed(2));
      }
      return monthlyAmounts;
    }

    const mult = 1 + (growthPercentage || 0) / 100;
    for (const p of periods) {
      const actualVal = Math.max(0, periodActuals[p.id] || 0);
      monthlyAmounts[p.id] = Number((actualVal * mult).toFixed(2));
    }
    return monthlyAmounts;
  }

  private sumPeriodPriorActual(
    priorEntries: Array<{ accountingDate?: string; entryType: string; amount: number }>,
    pPriorStart: string,
    pPriorEnd: string,
    isIncome: boolean,
  ): number {
    let net = 0;
    for (const entry of priorEntries) {
      const txDate = entry.accountingDate;
      if (!txDate || txDate < pPriorStart || txDate > pPriorEnd) {
        continue;
      }
      const debit = entry.entryType === 'DEBIT' ? Number(entry.amount) : 0;
      const credit = entry.entryType === 'CREDIT' ? Number(entry.amount) : 0;
      net += isIncome ? credit - debit : debit - credit;
    }
    return Math.max(0, net);
  }

  private async persistMonthlyAmounts(
    userId: string,
    periods: BudgetPeriodSummary[],
    accountId: string,
    subRowId: string | null | undefined,
    monthlyAmounts: Record<string, number>,
  ): Promise<void> {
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

      let item = this.findBudgetItem(budget.items, accountId, subRowId);
      if (item) {
        item.amount = amount;
      } else {
        item = new BudgetItem(undefined, budget.id!, accountId, amount, subRowId || null);
      }
      await this.budgetRepository.saveItem(item);
    }
  }
}
