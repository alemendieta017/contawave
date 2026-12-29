import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { getFriendlyPeriodName } from '../../../shared/domain/utils/date.utils';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { BudgetEnvelope, BudgetItem } from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort } from '../ports/budget-analytics-query.port';

@Injectable()
export class CopyPreviousBudgetUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  async execute(
    userId: string,
    periodId: string,
  ): Promise<{ success: boolean; copiedCount: number }> {
    return this.transactionManager.runInTransaction(async () => {
      // 1. Fetch current period and verify ownership
      const currentPeriod = await this.analyticsQuery.findPeriodByIdAndUser(periodId, userId);

      if (!currentPeriod) {
        throw new EntityNotFoundException('Period not found');
      }

      // 2. Find the previous period
      const previousPeriod = await this.analyticsQuery.findPreviousPeriod(
        userId,
        currentPeriod.startDate,
      );

      if (!previousPeriod) {
        return { success: true, copiedCount: 0 };
      }

      // 3. Find the previous budget and its items
      const previousBudget = await this.budgetRepository.findByUserAndPeriodId(
        userId,
        previousPeriod.id,
      );

      if (!previousBudget) {
        return { success: true, copiedCount: 0 };
      }

      const previousItems = await this.budgetRepository.findItemsByBudgetId(previousBudget.id!);

      if (previousItems.length === 0) {
        return { success: true, copiedCount: 0 };
      }

      // 4. Find or create current budget
      let currentBudget = await this.budgetRepository.findByUserAndPeriodId(userId, periodId);

      if (!currentBudget) {
        currentBudget = await this.budgetRepository.saveEnvelope(
          new BudgetEnvelope(
            undefined,
            userId,
            periodId,
            getFriendlyPeriodName(currentPeriod.name),
          ),
        );
      }

      // 5. Delete existing items in current budget
      await this.budgetRepository.deleteItemsByBudgetId(currentBudget.id!);

      // 6. Clone previous items into current budget
      const newItems = previousItems.map(
        (item) => new BudgetItem(undefined, currentBudget!.id!, item.accountId, item.amount),
      );

      await this.budgetRepository.saveItems(newItems);

      return {
        success: true,
        copiedCount: newItems.length,
      };
    });
  }
}
