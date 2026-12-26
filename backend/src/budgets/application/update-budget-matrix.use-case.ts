import { Injectable } from '@nestjs/common';
import { BatchUpdateBudgetMatrixRequest, MatrixCellUpdate } from '@sistema-contable/shared';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '../../shared/domain/exceptions/domain.exception';
import { BudgetEnvelope, BudgetItem } from '../domain/budget.model';
import { BudgetRepository } from '../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort, BudgetPeriodSummary } from './ports/budget-analytics-query.port';

@Injectable()
export class UpdateBudgetMatrixUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  async execute(
    userId: string,
    updatesOrBodyOrFiscalYear: string | MatrixCellUpdate[] | BatchUpdateBudgetMatrixRequest,
    maybeUpdates?: MatrixCellUpdate[],
  ): Promise<{ success: boolean; updatedCount: number }> {
    let updates: MatrixCellUpdate[] = [];

    if (Array.isArray(updatesOrBodyOrFiscalYear)) {
      updates = updatesOrBodyOrFiscalYear;
    } else if (
      typeof updatesOrBodyOrFiscalYear === 'object' &&
      updatesOrBodyOrFiscalYear !== null &&
      'updates' in updatesOrBodyOrFiscalYear
    ) {
      updates = updatesOrBodyOrFiscalYear.updates || [];
    } else if (typeof updatesOrBodyOrFiscalYear === 'string') {
      updates = maybeUpdates || [];
    }

    if (!updates || updates.length === 0) {
      return { success: true, updatedCount: 0 };
    }

    return this.transactionManager.runInTransaction(async () => {
      const periods = await this.analyticsQuery.findAllPeriodsByUser(userId);

      const periodMap = new Map<string, BudgetPeriodSummary>();
      for (const p of periods) {
        periodMap.set(p.id, p);
      }

      // Validate all periods in updates belong to this user
      for (const update of updates) {
        const period = periodMap.get(update.periodId);
        if (!period) {
          throw new DomainValidationException(
            `Period '${update.periodId}' does not exist for this user.`,
          );
        }
      }

      // Validate that all accountIds in updates belong to this user
      const accountIds = Array.from(new Set(updates.map((u) => u.accountId)));
      if (accountIds.length > 0) {
        const userAccounts = await this.analyticsQuery.findUserAccountsByIds(userId, accountIds);

        const userAccountIdSet = new Set(userAccounts.map((a) => a.id));
        for (const accountId of accountIds) {
          if (!userAccountIdSet.has(accountId)) {
            throw new DomainValidationException(
              `Account '${accountId}' not found or does not belong to user.`,
            );
          }
        }
      }

      // Group updates by periodId
      const updatesByPeriod = new Map<string, MatrixCellUpdate[]>();
      for (const update of updates) {
        if (!updatesByPeriod.has(update.periodId)) {
          updatesByPeriod.set(update.periodId, []);
        }
        updatesByPeriod.get(update.periodId)!.push(update);
      }

      let updatedCount = 0;

      for (const [periodId, periodUpdates] of updatesByPeriod.entries()) {
        const period = periodMap.get(periodId)!;

        // Find or create budget header
        let budget = await this.budgetRepository.findByUserAndPeriodId(userId, periodId, {
          includeItems: true,
        });

        if (!budget) {
          budget = await this.budgetRepository.saveEnvelope(
            new BudgetEnvelope(undefined, userId, periodId, period.name, []),
          );
        }

        const existingItems = budget.items || [];
        const itemMap = new Map<string, BudgetItem>();
        for (const item of existingItems) {
          const subKey = item.subRowId || '__default__';
          itemMap.set(`${item.accountId}_${subKey}`, item);
        }

        for (const cell of periodUpdates) {
          const subKey = cell.subRowId || '__default__';
          let item = itemMap.get(`${cell.accountId}_${subKey}`);
          if (cell.isDeleted) {
            if (item) {
              await this.budgetRepository.deleteItems([item]);
              itemMap.delete(`${cell.accountId}_${subKey}`);
              updatedCount++;
            }
            continue;
          }

          if (item) {
            item.amount = cell.amount;
            if (cell.subRowLabel !== undefined) {
              item.subRowLabel = cell.subRowLabel;
            }
            if (cell.cashFlowDirection !== undefined) {
              item.cashFlowDirection = cell.cashFlowDirection;
            }
            if (cell.flowIntention !== undefined) {
              item.flowIntention = cell.flowIntention;
            }
          } else {
            item = new BudgetItem(
              undefined,
              budget.id!,
              cell.accountId,
              cell.amount,
              cell.subRowId ?? null,
              cell.subRowLabel ?? null,
              cell.cashFlowDirection ?? null,
              cell.flowIntention ?? null,
            );
          }
          const savedItem = await this.budgetRepository.saveItem(item);
          itemMap.set(`${cell.accountId}_${subKey}`, savedItem);
          updatedCount++;
        }
      }

      return {
        success: true,
        updatedCount,
      };
    });
  }
}
