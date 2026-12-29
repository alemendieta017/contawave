import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { getFriendlyPeriodName } from '../../../shared/domain/utils/date.utils';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  BudgetEnvelope,
  BudgetItem,
  IBudgetUpdateDto,
  IBudgetUpdateResponse,
} from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
} from '../ports/budget-analytics-query.port';

@Injectable()
export class UpdateBudgetItemsUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  private validateAccountsEligibility(
    items: IBudgetUpdateDto['items'],
    accountMap: Map<string, BudgetAccountSummary>,
  ): void {
    for (const item of items) {
      const acc = accountMap.get(item.accountId);
      if (!acc) {
        throw new DomainValidationException(`Account ${item.accountId} not found`);
      }
      if (acc.status !== 'ACTIVE') {
        throw new DomainValidationException(`Account ${acc.name} is inactive`);
      }
      if (acc.type === 'EQUITY') {
        throw new DomainValidationException(`Cannot budget for EQUITY account ${acc.name}`);
      }
      if (acc.isCashOrBank) {
        throw new DomainValidationException(`Cannot budget for Cash/Bank account ${acc.name}`);
      }
    }
  }

  async execute(
    userId: string,
    periodId: string,
    dto: IBudgetUpdateDto,
  ): Promise<IBudgetUpdateResponse> {
    return this.transactionManager.runInTransaction(async () => {
      // 1. Fetch period and check if user owns it
      const period = await this.analyticsQuery.findPeriodByIdAndUser(periodId, userId);

      if (!period) {
        throw new EntityNotFoundException('Period not found');
      }

      // 2. Find or create the budget for this period
      let budget = await this.budgetRepository.findByUserAndPeriodId(userId, periodId);

      if (!budget) {
        budget = await this.budgetRepository.saveEnvelope(
          new BudgetEnvelope(undefined, userId, periodId, getFriendlyPeriodName(period.name)),
        );
      }

      // 3. Validate accounts eligibility
      const accountIds = dto.items.map((item) => item.accountId);
      if (accountIds.length === 0) {
        return { success: true, updatedCount: 0 };
      }

      const accounts = await this.analyticsQuery.findUserAccountsByIds(userId, accountIds);
      const accountMap = new Map(accounts.map((acc) => [acc.id, acc]));
      this.validateAccountsEligibility(dto.items, accountMap);

      // 4. Fetch existing budget items for batch update
      const existingItems = await this.budgetRepository.findItemsByBudgetId(budget.id!);

      const existingItemMap = new Map<string, BudgetItem>();
      for (const item of existingItems) {
        existingItemMap.set(item.accountId, item);
      }

      // Identify and remove omitted items
      const incomingAccountIds = new Set(dto.items.map((item) => item.accountId));
      const itemsToDelete = existingItems.filter((item) => !incomingAccountIds.has(item.accountId));
      if (itemsToDelete.length > 0) {
        await this.budgetRepository.deleteItems(itemsToDelete);
      }

      const itemsToSave: BudgetItem[] = [];
      for (const item of dto.items) {
        const existing = existingItemMap.get(item.accountId);
        if (existing) {
          existing.amount = item.amount;
          itemsToSave.push(existing);
        } else {
          itemsToSave.push(new BudgetItem(undefined, budget.id!, item.accountId, item.amount));
        }
      }

      await this.budgetRepository.saveItems(itemsToSave);

      return {
        success: true,
        updatedCount: itemsToSave.length,
      };
    });
  }
}
