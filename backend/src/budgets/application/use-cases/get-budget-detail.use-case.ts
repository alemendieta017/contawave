import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { getFriendlyPeriodName } from '../../../shared/domain/utils/date.utils';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { BudgetEnvelope, IBudgetDetail, IBudgetItem } from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort } from '../ports/budget-analytics-query.port';

@Injectable()
export class GetBudgetDetailUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  async execute(userId: string, periodId: string): Promise<IBudgetDetail> {
    return this.transactionManager.runInTransaction(async () => {
      // 1. Verify period exists and belongs to the user
      const period = await this.analyticsQuery.findPeriodByIdAndUser(periodId, userId);
      if (!period) {
        throw new EntityNotFoundException('Period not found');
      }

      // 2. Fetch budget for user and periodId, or create dynamically
      const friendlyName = getFriendlyPeriodName(period.name);
      let budget = await this.budgetRepository.findByUserAndPeriodId(userId, periodId);
      if (!budget) {
        budget = await this.budgetRepository.saveEnvelope(
          new BudgetEnvelope(undefined, userId, periodId, friendlyName),
        );
      }

      // 3. Get all eligible accounts: ACTIVE, not EQUITY, and not cash/bank
      const accounts = await this.analyticsQuery.findEligibleBudgetAccounts(userId);

      // 4. Fetch budget items saved for this budget
      const budgetItems = await this.budgetRepository.findItemsByBudgetId(budget.id!);

      const amountMap = new Map<string, number>();
      for (const item of budgetItems) {
        amountMap.set(item.accountId, Number(item.amount));
      }

      // 5. Map accounts to IBudgetItem
      const items: IBudgetItem[] = accounts.map((acc) => ({
        accountId: acc.id,
        accountName: acc.name,
        accountType: acc.type,
        parentId: acc.parentId || null,
        isCashOrBank: acc.isCashOrBank,
        amount: amountMap.get(acc.id) || 0,
      }));

      return {
        id: budget.id!,
        periodId: budget.periodId,
        periodName: period.name,
        friendlyName,
        startDate: period.startDate,
        endDate: period.endDate,
        isLocked: period.status === 'CLOSED',
        items,
      };
    });
  }
}
