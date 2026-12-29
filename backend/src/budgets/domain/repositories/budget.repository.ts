import {
  BudgetEnvelope,
  BudgetItem,
  BudgetReassignment,
  LegacyBudgetRecord,
} from '../models/budget.model';

export abstract class BudgetRepository {
  abstract findByUserAndPeriodId(
    userId: string,
    periodId: string,
    options?: { includeItems?: boolean },
  ): Promise<BudgetEnvelope | null>;

  abstract findByUserAndPeriodIds(
    userId: string,
    periodIds: string[],
    options?: { includeItems?: boolean },
  ): Promise<BudgetEnvelope[]>;

  abstract saveEnvelope(envelope: BudgetEnvelope): Promise<BudgetEnvelope>;
  abstract saveEnvelopes(envelopes: BudgetEnvelope[]): Promise<BudgetEnvelope[]>;

  abstract findItemsByBudgetId(budgetId: string): Promise<BudgetItem[]>;
  abstract findItemsByBudgetIdsAndAccount(
    budgetIds: string[],
    accountId: string,
  ): Promise<BudgetItem[]>;

  abstract saveItem(item: BudgetItem): Promise<BudgetItem>;
  abstract saveItems(items: BudgetItem[]): Promise<BudgetItem[]>;
  abstract deleteItems(items: BudgetItem[]): Promise<void>;
  abstract deleteItemsByBudgetId(budgetId: string): Promise<void>;
  abstract deleteMatrixRows(
    budgetIds: string[],
    accountId: string,
    subRowId?: string | null,
  ): Promise<number>;

  abstract saveReassignment(reassignment: BudgetReassignment): Promise<BudgetReassignment>;

  abstract findLegacyBudgetsForPeriod(
    userId: string,
    period: string,
  ): Promise<LegacyBudgetRecord[]>;

  abstract upsertLegacyBudgetLimit(
    userId: string,
    accountId: string,
    limit: number,
    period: string,
  ): Promise<LegacyBudgetRecord>;
}
