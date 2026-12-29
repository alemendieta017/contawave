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
  IBudgetReplicateDto,
  IBudgetReplicateResponse,
} from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
} from '../ports/budget-analytics-query.port';

@Injectable()
export class ReplicateBudgetItemUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  private assertEligibleAccount(account: BudgetAccountSummary | null): void {
    if (!account) {
      throw new DomainValidationException('Account not found');
    }
    if (account.status !== 'ACTIVE') {
      throw new DomainValidationException(`Account ${account.name} is inactive`);
    }
    if (account.type === 'EQUITY') {
      throw new DomainValidationException(`Cannot budget for EQUITY account ${account.name}`);
    }
    if (account.isCashOrBank) {
      throw new DomainValidationException(`Cannot budget for Cash/Bank account ${account.name}`);
    }
  }

  async execute(userId: string, dto: IBudgetReplicateDto): Promise<IBudgetReplicateResponse> {
    return this.transactionManager.runInTransaction(async () => {
      // 1. Fetch period and check if user owns it
      const period = await this.analyticsQuery.findPeriodByIdAndUser(dto.periodId, userId);

      if (!period) {
        throw new EntityNotFoundException('Period not found');
      }

      // 2. Validate account exists, belongs to the user, and is eligible
      const account = await this.analyticsQuery.findUserAccountById(userId, dto.accountId);
      this.assertEligibleAccount(account);

      // 3. Find all periods of that calendar year
      const yearStr = period.name.substring(0, 4);
      const userPeriods = await this.analyticsQuery.findAllPeriodsByUser(userId, 'name');
      const allPeriods = userPeriods.filter((p) => p.name.startsWith(`${yearStr}-`));

      const periodIds = allPeriods.map((p) => p.id);

      // Fetch all existing budgets for these periods in batch
      const existingBudgets = await this.budgetRepository.findByUserAndPeriodIds(userId, periodIds);

      const budgetMap = new Map<string, BudgetEnvelope>();
      for (const b of existingBudgets) {
        budgetMap.set(b.periodId, b);
      }

      // Create missing budgets in batch
      const budgetsToSave: BudgetEnvelope[] = [];
      for (const p of allPeriods) {
        if (!budgetMap.has(p.id)) {
          budgetsToSave.push(
            new BudgetEnvelope(undefined, userId, p.id, getFriendlyPeriodName(p.name)),
          );
        }
      }

      if (budgetsToSave.length > 0) {
        const savedBudgets = await this.budgetRepository.saveEnvelopes(budgetsToSave);
        for (const b of savedBudgets) {
          budgetMap.set(b.periodId, b);
        }
      }

      const budgetIds = Array.from(budgetMap.values()).map((b) => b.id!);

      // Fetch existing budget items for target account in batch
      const existingItems = await this.budgetRepository.findItemsByBudgetIdsAndAccount(
        budgetIds,
        dto.accountId,
      );

      const itemMap = new Map<string, BudgetItem>();
      for (const item of existingItems) {
        itemMap.set(item.budgetId, item);
      }

      const itemsToSave: BudgetItem[] = [];
      const replicatedPeriods: string[] = [];

      for (const p of allPeriods) {
        const budget = budgetMap.get(p.id)!;
        let budgetItem = itemMap.get(budget.id!);

        if (budgetItem) {
          budgetItem.amount = dto.amount;
        } else {
          budgetItem = new BudgetItem(undefined, budget.id!, dto.accountId, dto.amount);
        }
        itemsToSave.push(budgetItem);
        replicatedPeriods.push(p.name);
      }

      await this.budgetRepository.saveItems(itemsToSave);

      return {
        success: true,
        replicatedPeriods,
      };
    });
  }
}
