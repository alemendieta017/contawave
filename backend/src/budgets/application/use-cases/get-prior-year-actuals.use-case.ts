import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { BudgetEnvelope, BudgetItem } from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '../ports/budget-analytics-query.port';

@Injectable()
export class GetPriorYearActualsUseCase {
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
    params: { fiscalYearId?: string; adjustmentPercentage?: number; accountIds?: string[] },
  ): Promise<{
    success: boolean;
    matrix: Array<{ accountId: string; amounts: Record<string, number> }>;
  }> {
    const { adjustmentPercentage = 0, accountIds } = params;

    return this.transactionManager.runInTransaction(async () => {
      const periods = await this.analyticsQuery.findAllPeriodsByUser(userId, 'startDate');
      const priorYearStart = this.shiftYear(periods[0]?.startDate || '2026-01-01', -1);
      const priorYearEnd = this.shiftYear(periods[periods.length - 1]?.endDate || '2026-12-31', -1);

      const accounts = await this.analyticsQuery.findEligibleBudgetAccounts(userId, accountIds);
      const multiplier = 1 + adjustmentPercentage / 100;
      const matrixResult: Array<{ accountId: string; amounts: Record<string, number> }> = [];

      for (const account of accounts) {
        const amounts = await this.computeAndSaveAccountActuals(
          userId,
          account,
          periods,
          priorYearStart,
          priorYearEnd,
          multiplier,
        );
        matrixResult.push({ accountId: account.id, amounts });
      }

      return {
        success: true,
        matrix: matrixResult,
      };
    });
  }

  private async computeAndSaveAccountActuals(
    userId: string,
    account: BudgetAccountSummary,
    periods: BudgetPeriodSummary[],
    priorYearStart: string,
    priorYearEnd: string,
    multiplier: number,
  ): Promise<Record<string, number>> {
    const entries = await this.analyticsQuery.getAccountJournalEntriesInDateRange(
      userId,
      account.id,
      priorYearStart,
      priorYearEnd,
    );
    const amounts: Record<string, number> = {};

    for (const p of periods) {
      if (p.status === 'CLOSED') continue;

      const rawActual = this.sumEntriesForPeriod(
        entries,
        this.shiftYear(p.startDate, -1),
        this.shiftYear(p.endDate, -1),
        account.type === 'INCOME',
      );
      const adjustedVal = Number((rawActual * multiplier).toFixed(2));
      amounts[p.id] = adjustedVal;
      await this.upsertBudgetItem(userId, p, account.id, adjustedVal);
    }

    return amounts;
  }

  private sumEntriesForPeriod(
    entries: Array<{ accountingDate?: string; entryType: string; amount: number }>,
    pPriorStart: string,
    pPriorEnd: string,
    isIncome: boolean,
  ): number {
    let netSum = 0;
    for (const entry of entries) {
      const txDate = entry.accountingDate;
      if (!txDate || txDate < pPriorStart || txDate > pPriorEnd) continue;
      const debit = entry.entryType === 'DEBIT' ? Number(entry.amount) : 0;
      const credit = entry.entryType === 'CREDIT' ? Number(entry.amount) : 0;
      netSum += isIncome ? credit - debit : debit - credit;
    }
    return Math.max(0, netSum);
  }

  private async upsertBudgetItem(
    userId: string,
    period: BudgetPeriodSummary,
    accountId: string,
    amount: number,
  ): Promise<void> {
    let budget = await this.budgetRepository.findByUserAndPeriodId(userId, period.id, {
      includeItems: true,
    });
    if (!budget) {
      budget = await this.budgetRepository.saveEnvelope(
        new BudgetEnvelope(undefined, userId, period.id, period.name, []),
      );
    }

    const existing = (budget.items || []).find((it) => it.accountId === accountId);
    if (existing) {
      existing.amount = amount;
      await this.budgetRepository.saveItem(existing);
      return;
    }
    await this.budgetRepository.saveItem(new BudgetItem(undefined, budget.id!, accountId, amount));
  }
}
