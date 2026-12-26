import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { BudgetEnvelope, BudgetItem } from '../domain/budget.model';
import { BudgetRepository } from '../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort } from './ports/budget-analytics-query.port';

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
      const firstPeriodStart = periods[0]?.startDate || '2026-01-01';
      const lastPeriodEnd = periods[periods.length - 1]?.endDate || '2026-12-31';
      const priorYearStart = this.shiftYear(firstPeriodStart, -1);
      const priorYearEnd = this.shiftYear(lastPeriodEnd, -1);

      // Query target accounts
      const accounts = await this.analyticsQuery.findEligibleBudgetAccounts(userId, accountIds);

      const multiplier = 1 + adjustmentPercentage / 100;
      const matrixResult: Array<{ accountId: string; amounts: Record<string, number> }> = [];

      for (const account of accounts) {
        // Query journal entries for this account in prior year date range
        const entries = await this.analyticsQuery.getAccountJournalEntriesInDateRange(
          userId,
          account.id,
          priorYearStart,
          priorYearEnd,
        );

        const amounts: Record<string, number> = {};

        for (let i = 0; i < periods.length; i++) {
          const p = periods[i];
          const pPriorStart = this.shiftYear(p.startDate, -1);
          const pPriorEnd = this.shiftYear(p.endDate, -1);

          const periodEntries = entries.filter((entry) => {
            const txDate = entry.accountingDate;
            return txDate && txDate >= pPriorStart && txDate <= pPriorEnd;
          });

          let netSum = 0;
          for (const entry of periodEntries) {
            const debit = entry.entryType === 'DEBIT' ? Number(entry.amount) : 0;
            const credit = entry.entryType === 'CREDIT' ? Number(entry.amount) : 0;
            const net = account.type === 'INCOME' ? credit - debit : debit - credit;
            netSum += net;
          }

          if (p.status !== 'CLOSED') {
            const rawActual = Math.max(0, netSum);
            const adjustedVal = Number((rawActual * multiplier).toFixed(2));
            amounts[p.id] = adjustedVal;

            // Save to database
            let budget = await this.budgetRepository.findByUserAndPeriodId(userId, p.id, {
              includeItems: true,
            });

            if (!budget) {
              budget = await this.budgetRepository.saveEnvelope(
                new BudgetEnvelope(undefined, userId, p.id, p.name, []),
              );
            }

            let item = (budget.items || []).find((it) => it.accountId === account.id);
            if (item) {
              item.amount = adjustedVal;
            } else {
              item = new BudgetItem(undefined, budget.id!, account.id, adjustedVal);
            }
            await this.budgetRepository.saveItem(item);
          }
        }

        matrixResult.push({
          accountId: account.id,
          amounts,
        });
      }

      return {
        success: true,
        matrix: matrixResult,
      };
    });
  }
}
