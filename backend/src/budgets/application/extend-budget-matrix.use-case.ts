import { Injectable } from '@nestjs/common';
import {
  ExtendBudgetMatrixRequest,
  ExtendBudgetMatrixRequestSchema,
  ExtendBudgetMatrixResponse,
} from '@sistema-contable/shared';
import { EnsurePeriodService } from '../../periods/application/ensure-period.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { BudgetEnvelope, BudgetItem } from '../domain/budget.model';
import { BudgetRepository } from '../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort } from './ports/budget-analytics-query.port';

@Injectable()
export class ExtendBudgetMatrixUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  private getPreviousMonth(period: string): string {
    const [year, month] = period.split('-').map(Number);
    if (month === 1) {
      return `${year - 1}-12`;
    }
    return `${year}-${String(month - 1).padStart(2, '0')}`;
  }

  async execute(
    userId: string,
    dto: ExtendBudgetMatrixRequest,
  ): Promise<ExtendBudgetMatrixResponse> {
    const parsed = ExtendBudgetMatrixRequestSchema.parse(dto);
    const { targetPeriod, copyFromPrevious = true } = parsed;

    return this.transactionManager.runInTransaction(async () => {
      // 1. Ensure target period and any intervening gaps are provisioned atomically
      const periodEntity = await this.ensurePeriodService.ensurePeriod(userId, targetPeriod);

      let itemsCopied = 0;

      // 2. If copyFromPrevious is enabled, copy budget items from targetPeriod - 1 month
      if (copyFromPrevious) {
        const prevMonthStr = this.getPreviousMonth(targetPeriod);
        const prevPeriod = await this.analyticsQuery.findPeriodByUserAndName(userId, prevMonthStr);

        if (prevPeriod) {
          const prevBudget = await this.budgetRepository.findByUserAndPeriodId(
            userId,
            prevPeriod.id,
            { includeItems: true },
          );

          if (prevBudget && prevBudget.items.length > 0) {
            let targetBudget = await this.budgetRepository.findByUserAndPeriodId(
              userId,
              periodEntity.id!,
              { includeItems: true },
            );

            if (!targetBudget) {
              targetBudget = await this.budgetRepository.saveEnvelope(
                new BudgetEnvelope(undefined, userId, periodEntity.id!, periodEntity.name, []),
              );
            }

            const existingItems = targetBudget.items || [];
            const existingKeys = new Set(
              existingItems.map((item) => `${item.accountId}_${item.subRowId || '__default__'}`),
            );

            const itemsToSave: BudgetItem[] = [];

            for (const prevItem of prevBudget.items) {
              const itemKey = `${prevItem.accountId}_${prevItem.subRowId || '__default__'}`;
              if (!existingKeys.has(itemKey)) {
                itemsToSave.push(
                  new BudgetItem(
                    undefined,
                    targetBudget.id!,
                    prevItem.accountId,
                    prevItem.amount,
                    prevItem.subRowId,
                    prevItem.subRowLabel,
                    prevItem.cashFlowDirection,
                    prevItem.flowIntention,
                  ),
                );
                existingKeys.add(itemKey);
              }
            }

            if (itemsToSave.length > 0) {
              await this.budgetRepository.saveItems(itemsToSave);
              itemsCopied = itemsToSave.length;
            }
          }
        }
      }

      return {
        success: true,
        provisionedPeriod: {
          id: periodEntity.id!,
          name: periodEntity.name,
          startDate: periodEntity.startDate,
          endDate: periodEntity.endDate,
          status: periodEntity.status,
        },
        itemsCopied,
      };
    });
  }
}
