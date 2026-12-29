import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { ReportsQueryPort } from '../ports/reports-query.port';

@Injectable()
export class GetCategoryStatisticsUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly reportsQuery: ReportsQueryPort,
  ) {}

  async execute(
    userId: string,
    period: string,
    type: 'INCOME' | 'EXPENSE',
    _timezoneOffset?: number,
  ) {
    return this.txManager.runInTransaction(
      async () => {
        // Parse period boundaries
        const [year, month] = period.split('-').map(Number);
        const startDate = `${period}-01`;
        const endDate = new Date(Date.UTC(year, month, 0)).toISOString().split('T')[0];

        // If it's an expense, we track DEBIT entries. If income, we track CREDIT entries.
        const entryType = type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';

        // Query aggregated sums for the chosen type in the period
        const sums = await this.reportsQuery.sumCategoryEntries(
          userId,
          startDate,
          endDate,
          type,
          entryType,
        );

        const items = sums.map((row) => ({
          accountId: row.accountId,
          accountName: row.accountName,
          amount: Number(row.sum || 0),
          percentage: 0,
        }));

        // Calculate grand total
        const grandTotal = items.reduce((sum, item) => sum + item.amount, 0);

        // Compute percentages
        if (grandTotal > 0) {
          for (const item of items) {
            item.percentage = Number(((item.amount / grandTotal) * 100).toFixed(2));
          }
        }

        // Sort DESC by amount
        return items.sort((a, b) => b.amount - a.amount);
      },
      { isolation: 'READ UNCOMMITTED' },
    );
  }
}
