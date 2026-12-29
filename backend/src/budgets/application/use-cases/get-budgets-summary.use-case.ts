import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { Budget, LegacyBudgetRecord } from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort } from '../ports/budget-analytics-query.port';

@Injectable()
export class GetBudgetsSummaryUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  async execute(userId: string, period: string) {
    return this.transactionManager.runInTransaction(
      async () => {
        // 1. Fetch budgets for the period and general budgets (period '0000-00')
        const allBudgets = await this.budgetRepository.findLegacyBudgetsForPeriod(userId, period);

        // Deduplicate: group by accountId, prefer the one with matching period
        const budgetMap = new Map<string, LegacyBudgetRecord>();
        for (const b of allBudgets) {
          const existing = budgetMap.get(b.accountId);
          if (!existing || b.period === period) {
            budgetMap.set(b.accountId, b);
          }
        }
        const budgets = Array.from(budgetMap.values());

        // 2. Parse period boundaries
        const [year, month] = period.split('-').map(Number);
        const startDate = `${period}-01`;
        const endDate = new Date(Date.UTC(year, month, 0)).toISOString().split('T')[0];

        // 3. Query aggregated DEBIT spending for these accounts in the month period
        const spentMap = await this.analyticsQuery.getJournalEntryDebitSumsByDateRange(
          userId,
          startDate,
          endDate,
        );

        // 4. Map to summary data
        return budgets.map((b) => {
          const spent = spentMap[b.accountId] || 0.0;
          const limit = Number(b.limit);

          const domainBudget = new Budget(b.id, userId, b.accountId, limit, period);
          const percentage = domainBudget.getSpentPercentage(spent);
          const isExceeded = domainBudget.isExceeded(spent);

          return {
            id: b.id,
            accountId: b.accountId,
            accountName: b.accountName || 'Category',
            limit,
            spent,
            percentage,
            isExceeded,
            period,
          };
        });
      },
      { isolation: 'READ UNCOMMITTED' },
    );
  }
}
