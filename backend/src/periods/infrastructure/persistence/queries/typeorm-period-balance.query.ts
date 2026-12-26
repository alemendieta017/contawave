import { Injectable } from '@nestjs/common';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  DefaultBudgetEntry,
  PeriodAccountSummary,
  PeriodBalanceQueryPort,
} from '../../../application/ports/period-balance-query.port';

@Injectable()
export class TypeOrmPeriodBalanceQuery extends PeriodBalanceQueryPort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findUserAccounts(userId: string, accountIds?: string[]): Promise<PeriodAccountSummary[]> {
    if (accountIds !== undefined && accountIds.length === 0) {
      return [];
    }

    const manager = this.txManager.getManager();
    if (accountIds && accountIds.length > 0) {
      const uniqueIds = Array.from(new Set(accountIds));
      const placeholders = uniqueIds.map((_, idx) => `$${idx + 2}`).join(', ');
      return manager.query(
        `SELECT id, user_id AS "userId", type FROM "accounts" WHERE "user_id" = $1 AND "id" IN (${placeholders})`,
        [userId, ...uniqueIds],
      );
    }

    return manager.query(
      `SELECT id, user_id AS "userId", type FROM "accounts" WHERE "user_id" = $1`,
      [userId],
    );
  }

  async ensureDefaultBudget(userId: string, periodId: string, name: string): Promise<void> {
    const manager = this.txManager.getManager();
    await manager.query(
      `INSERT INTO "budgets" ("user_id", "period_id", "name") VALUES ($1, $2, $3) ON CONFLICT ("period_id") DO NOTHING`,
      [userId, periodId, name],
    );
  }

  async ensureDefaultBudgets(userId: string, entries: DefaultBudgetEntry[]): Promise<void> {
    if (entries.length === 0) {
      return;
    }

    const manager = this.txManager.getManager();
    const existing: Array<{ periodId: string }> = await manager.query(
      `SELECT "period_id" AS "periodId" FROM "budgets" WHERE "user_id" = $1`,
      [userId],
    );
    const existingPeriodIds = new Set(existing.map((row) => row.periodId));
    const missing = entries.filter((entry) => !existingPeriodIds.has(entry.periodId));

    if (missing.length === 0) {
      return;
    }

    const valuesSql = missing.map((_, i) => `($1, $${i * 2 + 2}, $${i * 2 + 3})`).join(', ');
    const params: unknown[] = [userId];
    for (const entry of missing) {
      params.push(entry.periodId, entry.name);
    }

    await manager.query(
      `INSERT INTO "budgets" ("user_id", "period_id", "name") VALUES ${valuesSql} ON CONFLICT ("period_id") DO NOTHING`,
      params,
    );
  }
}
