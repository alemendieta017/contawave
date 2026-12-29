import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort } from '../ports/budget-analytics-query.port';

@Injectable()
export class DeleteBudgetMatrixRowUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  async execute(
    userId: string,
    _fiscalYearId: string,
    accountId: string,
    subRowId?: string | null,
  ): Promise<{ success: boolean; deletedCount: number }> {
    return this.transactionManager.runInTransaction(async () => {
      const periods = await this.analyticsQuery.findAllPeriodsByUser(userId);

      const periodIds = periods.map((p) => p.id);
      if (periodIds.length === 0) {
        return { success: true, deletedCount: 0 };
      }

      const budgets = await this.budgetRepository.findByUserAndPeriodIds(userId, periodIds);

      const budgetIds = budgets.map((b) => b.id!);
      if (budgetIds.length === 0) {
        return { success: true, deletedCount: 0 };
      }

      const hasValidSubRow =
        subRowId !== undefined &&
        subRowId !== null &&
        subRowId.trim() !== '' &&
        subRowId !== 'null';

      const deletedCount = await this.budgetRepository.deleteMatrixRows(
        budgetIds,
        accountId,
        hasValidSubRow ? subRowId!.trim() : null,
      );

      return {
        success: true,
        deletedCount,
      };
    });
  }
}
