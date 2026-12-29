import { Injectable } from '@nestjs/common';
import { BatchUpdateBudgetMatrixRequest, MatrixCellUpdate } from '@sistema-contable/shared';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import { BudgetEnvelope, BudgetItem } from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import {
  BudgetAnalyticsQueryPort,
  BudgetPeriodSummary,
} from '../ports/budget-analytics-query.port';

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
    const updates = this.resolveUpdates(updatesOrBodyOrFiscalYear, maybeUpdates);

    if (!updates || updates.length === 0) {
      return { success: true, updatedCount: 0 };
    }

    return this.transactionManager.runInTransaction(async () => {
      const periodMap = await this.validateAndMapPeriods(userId, updates);
      await this.validateAccountsExist(userId, updates);

      const updatesByPeriod = this.groupUpdatesByPeriod(updates);
      let updatedCount = 0;

      for (const [periodId, periodUpdates] of updatesByPeriod.entries()) {
        updatedCount += await this.applyPeriodUpdates(
          userId,
          periodMap.get(periodId)!,
          periodUpdates,
        );
      }

      return {
        success: true,
        updatedCount,
      };
    });
  }

  private resolveUpdates(
    updatesOrBodyOrFiscalYear: string | MatrixCellUpdate[] | BatchUpdateBudgetMatrixRequest,
    maybeUpdates?: MatrixCellUpdate[],
  ): MatrixCellUpdate[] {
    if (Array.isArray(updatesOrBodyOrFiscalYear)) {
      return updatesOrBodyOrFiscalYear;
    }
    if (
      typeof updatesOrBodyOrFiscalYear === 'object' &&
      updatesOrBodyOrFiscalYear !== null &&
      'updates' in updatesOrBodyOrFiscalYear
    ) {
      return updatesOrBodyOrFiscalYear.updates || [];
    }
    if (typeof updatesOrBodyOrFiscalYear === 'string') {
      return maybeUpdates || [];
    }
    return [];
  }

  private async validateAndMapPeriods(
    userId: string,
    updates: MatrixCellUpdate[],
  ): Promise<Map<string, BudgetPeriodSummary>> {
    const periods = await this.analyticsQuery.findAllPeriodsByUser(userId);
    const periodMap = new Map(periods.map((p) => [p.id, p]));

    for (const update of updates) {
      if (!periodMap.has(update.periodId)) {
        throw new DomainValidationException(
          `Period '${update.periodId}' does not exist for this user.`,
        );
      }
    }

    return periodMap;
  }

  private async validateAccountsExist(userId: string, updates: MatrixCellUpdate[]): Promise<void> {
    const accountIds = Array.from(new Set(updates.map((u) => u.accountId)));
    if (accountIds.length === 0) return;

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

  private groupUpdatesByPeriod(updates: MatrixCellUpdate[]): Map<string, MatrixCellUpdate[]> {
    const updatesByPeriod = new Map<string, MatrixCellUpdate[]>();
    for (const update of updates) {
      const list = updatesByPeriod.get(update.periodId) ?? [];
      list.push(update);
      updatesByPeriod.set(update.periodId, list);
    }
    return updatesByPeriod;
  }

  private async applyPeriodUpdates(
    userId: string,
    period: BudgetPeriodSummary,
    periodUpdates: MatrixCellUpdate[],
  ): Promise<number> {
    let budget = await this.budgetRepository.findByUserAndPeriodId(userId, period.id, {
      includeItems: true,
    });

    if (!budget) {
      budget = await this.budgetRepository.saveEnvelope(
        new BudgetEnvelope(undefined, userId, period.id, period.name, []),
      );
    }

    const itemMap = new Map<string, BudgetItem>();
    for (const item of budget.items || []) {
      itemMap.set(`${item.accountId}_${item.subRowId || '__default__'}`, item);
    }

    let updatedCount = 0;
    for (const cell of periodUpdates) {
      updatedCount += await this.applyCellUpdate(budget.id!, itemMap, cell);
    }
    return updatedCount;
  }

  private async applyCellUpdate(
    budgetId: string,
    itemMap: Map<string, BudgetItem>,
    cell: MatrixCellUpdate,
  ): Promise<number> {
    const key = `${cell.accountId}_${cell.subRowId || '__default__'}`;
    const existing = itemMap.get(key);

    if (cell.isDeleted) {
      if (!existing) return 0;
      await this.budgetRepository.deleteItems([existing]);
      itemMap.delete(key);
      return 1;
    }

    const item = existing
      ? this.updateExistingCellItem(existing, cell)
      : new BudgetItem(
          undefined,
          budgetId,
          cell.accountId,
          cell.amount,
          cell.subRowId ?? null,
          cell.subRowLabel ?? null,
          cell.cashFlowDirection ?? null,
          cell.flowIntention ?? null,
        );

    const savedItem = await this.budgetRepository.saveItem(item);
    itemMap.set(key, savedItem);
    return 1;
  }

  private updateExistingCellItem(item: BudgetItem, cell: MatrixCellUpdate): BudgetItem {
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
    return item;
  }
}
