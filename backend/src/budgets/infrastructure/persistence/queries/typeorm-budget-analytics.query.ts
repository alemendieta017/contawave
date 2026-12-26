import { Injectable } from '@nestjs/common';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
  BudgetJournalEntryFact,
  BudgetPeriodSummary,
} from '../../../application/ports/budget-analytics-query.port';

@Injectable()
export class TypeOrmBudgetAnalyticsQuery extends BudgetAnalyticsQueryPort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findPeriodByIdAndUser(
    periodId: string,
    userId: string,
  ): Promise<BudgetPeriodSummary | null> {
    const rows = await this.txManager.getManager().query<BudgetPeriodSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "id" = $1 AND "user_id" = $2
       LIMIT 1`,
      [periodId, userId],
    );
    return rows[0] ?? null;
  }

  async findPeriodByUserAndName(userId: string, name: string): Promise<BudgetPeriodSummary | null> {
    const rows = await this.txManager.getManager().query<BudgetPeriodSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1 AND "name" = $2
       LIMIT 1`,
      [userId, name],
    );
    return rows[0] ?? null;
  }

  async findAllPeriodsByUser(
    userId: string,
    orderBy: 'name' | 'startDate' = 'startDate',
  ): Promise<BudgetPeriodSummary[]> {
    const orderColumn = orderBy === 'name' ? '"name"' : '"start_date"';
    return this.txManager.getManager().query<BudgetPeriodSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1
       ORDER BY ${orderColumn} ASC`,
      [userId],
    );
  }

  async findPeriodsByNames(userId: string, names: string[]): Promise<BudgetPeriodSummary[]> {
    if (names.length === 0) {
      return [];
    }
    const placeholders = names.map((_, idx) => `$${idx + 2}`).join(', ');
    return this.txManager.getManager().query<BudgetPeriodSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1 AND "name" IN (${placeholders})
       ORDER BY "name" ASC`,
      [userId, ...names],
    );
  }

  async findPreviousPeriod(
    userId: string,
    currentStartDate: string,
  ): Promise<BudgetPeriodSummary | null> {
    const rows = await this.txManager.getManager().query<BudgetPeriodSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1 AND "end_date" < $2
       ORDER BY "end_date" DESC
       LIMIT 1`,
      [userId, currentStartDate],
    );
    return rows[0] ?? null;
  }

  async findEligibleBudgetAccounts(
    userId: string,
    accountIds?: string[],
  ): Promise<BudgetAccountSummary[]> {
    if (accountIds !== undefined && accountIds.length === 0) {
      return [];
    }

    const params: unknown[] = [userId];
    let accountFilter = '';
    if (accountIds && accountIds.length > 0) {
      const uniqueIds = Array.from(new Set(accountIds));
      const placeholders = uniqueIds.map((_, idx) => `$${idx + 2}`).join(', ');
      accountFilter = ` AND "id" IN (${placeholders})`;
      params.push(...uniqueIds);
    }

    return this.txManager.getManager().query<BudgetAccountSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "type", "parent_id" AS "parentId", "status", "is_cash_or_bank" AS "isCashOrBank", "is_control_account" AS "isControlAccount", "system_role" AS "systemRole"
       FROM "accounts"
       WHERE "user_id" = $1
         AND "status" = 'ACTIVE'
         AND "is_cash_or_bank" = false
         AND "type" != 'EQUITY'${accountFilter}`,
      params,
    );
  }

  async findActiveMatrixAccounts(
    userId: string,
    categoryFilter?: string,
  ): Promise<BudgetAccountSummary[]> {
    const params: unknown[] = [userId];
    let categorySql = '';

    if (categoryFilter) {
      let resolvedType = categoryFilter;
      if (categoryFilter === 'INGRESOS' || categoryFilter === 'INCOME') {
        resolvedType = 'INCOME';
      } else if (
        categoryFilter === 'EGRESOS' ||
        categoryFilter === 'EXPENSE' ||
        categoryFilter === 'GASTOS_VIDA'
      ) {
        resolvedType = 'EXPENSE';
      } else if (categoryFilter === 'AHORRO_INVERSIONES' || categoryFilter === 'ASSET') {
        resolvedType = 'ASSET';
      } else if (
        categoryFilter === 'DEUDAS_FINANCIACION' ||
        categoryFilter === 'FINANCIAMIENTO_AHORRO' ||
        categoryFilter === 'LIABILITY'
      ) {
        resolvedType = 'LIABILITY';
      }
      params.push(resolvedType);
      categorySql = ' AND "type" = $2';
    }

    return this.txManager.getManager().query<BudgetAccountSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "type", "parent_id" AS "parentId", "status", "is_cash_or_bank" AS "isCashOrBank", "is_control_account" AS "isControlAccount", "system_role" AS "systemRole"
       FROM "accounts"
       WHERE "user_id" = $1
         AND "status" = 'ACTIVE'
         AND "is_cash_or_bank" = false
         AND "is_control_account" = false
         AND "type" != 'EQUITY'
         AND ("system_role" IS NULL OR "system_role" != 'CAPITAL')${categorySql}
       ORDER BY "name" ASC`,
      params,
    );
  }

  async findAllUserAccounts(userId: string): Promise<BudgetAccountSummary[]> {
    return this.txManager.getManager().query<BudgetAccountSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "type", "parent_id" AS "parentId", "status", "is_cash_or_bank" AS "isCashOrBank", "is_control_account" AS "isControlAccount", "system_role" AS "systemRole"
       FROM "accounts"
       WHERE "user_id" = $1`,
      [userId],
    );
  }

  async findUserAccountsByIds(
    userId: string,
    accountIds: string[],
  ): Promise<BudgetAccountSummary[]> {
    if (accountIds.length === 0) {
      return [];
    }
    const uniqueIds = Array.from(new Set(accountIds));
    const placeholders = uniqueIds.map((_, idx) => `$${idx + 2}`).join(', ');
    return this.txManager.getManager().query<BudgetAccountSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "type", "parent_id" AS "parentId", "status", "is_cash_or_bank" AS "isCashOrBank", "is_control_account" AS "isControlAccount", "system_role" AS "systemRole"
       FROM "accounts"
       WHERE "user_id" = $1 AND "id" IN (${placeholders})`,
      [userId, ...uniqueIds],
    );
  }

  async findUserAccountById(
    userId: string,
    accountId: string,
  ): Promise<BudgetAccountSummary | null> {
    const rows = await this.txManager.getManager().query<BudgetAccountSummary[]>(
      `SELECT "id", "user_id" AS "userId", "name", "type", "parent_id" AS "parentId", "status", "is_cash_or_bank" AS "isCashOrBank", "is_control_account" AS "isControlAccount", "system_role" AS "systemRole"
       FROM "accounts"
       WHERE "user_id" = $1 AND "id" = $2
       LIMIT 1`,
      [userId, accountId],
    );
    return rows[0] ?? null;
  }

  async getJournalEntryDebitSumsByDateRange(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<Record<string, number>> {
    const rows = await this.txManager
      .getManager()
      .query<Array<{ accountId: string; sum: string | number }>>(
        `SELECT entry."account_id" AS "accountId", SUM(entry."amount_base") AS "sum"
         FROM "journal_entries" entry
         INNER JOIN "transactions" tx ON tx."id" = entry."transaction_id"
         WHERE tx."user_id" = $1
           AND entry."entry_type" = 'DEBIT'
           AND tx."accounting_date" >= $2
           AND tx."accounting_date" <= $3
         GROUP BY entry."account_id"`,
        [userId, startDate, endDate],
      );

    const spentMap: Record<string, number> = {};
    for (const row of rows) {
      spentMap[row.accountId] = Number(row.sum || 0);
    }
    return spentMap;
  }

  async getJournalEntrySumsByDateRange(
    userId: string,
    startDate: string,
    endDate: string,
    useBaseAmount = true,
  ): Promise<Record<string, { DEBIT: number; CREDIT: number }>> {
    const amountColumn = useBaseAmount ? 'entry."amount_base"' : 'entry."amount"';
    const rows = await this.txManager
      .getManager()
      .query<Array<{ accountId: string; entryType: 'DEBIT' | 'CREDIT'; sum: string | number }>>(
        `SELECT entry."account_id" AS "accountId", entry."entry_type" AS "entryType", SUM(${amountColumn}) AS "sum"
         FROM "journal_entries" entry
         INNER JOIN "transactions" tx ON tx."id" = entry."transaction_id"
         WHERE tx."user_id" = $1
           AND tx."accounting_date" >= $2
           AND tx."accounting_date" <= $3
         GROUP BY entry."account_id", entry."entry_type"`,
        [userId, startDate, endDate],
      );

    const sumMap: Record<string, { DEBIT: number; CREDIT: number }> = {};
    for (const row of rows) {
      const accId = row.accountId;
      const entryType = row.entryType;
      const sum = Number(row.sum || 0);

      if (!sumMap[accId]) {
        sumMap[accId] = { DEBIT: 0, CREDIT: 0 };
      }
      sumMap[accId][entryType] = sum;
    }
    return sumMap;
  }

  async getAccountJournalEntriesInDateRange(
    userId: string,
    accountId: string,
    startDate: string,
    endDate: string,
  ): Promise<BudgetJournalEntryFact[]> {
    const rows = await this.txManager
      .getManager()
      .query<
        Array<{ entryType: 'DEBIT' | 'CREDIT'; amount: string | number; accountingDate: string }>
      >(
        `SELECT entry."entry_type" AS "entryType", entry."amount" AS "amount", tx."accounting_date"::text AS "accountingDate"
         FROM "journal_entries" entry
         INNER JOIN "transactions" tx ON tx."id" = entry."transaction_id"
         WHERE tx."user_id" = $1
           AND entry."account_id" = $2
           AND tx."accounting_date" >= $3
           AND tx."accounting_date" <= $4`,
        [userId, accountId, startDate, endDate],
      );

    return rows.map((row) => ({
      entryType: row.entryType,
      amount: Number(row.amount || 0),
      accountingDate: row.accountingDate,
    }));
  }

  async getInitialCashBalanceForPeriod(
    userId: string,
    periodId: string,
    useClosingFallback = false,
  ): Promise<number> {
    const rows = await this.txManager
      .getManager()
      .query<
        Array<{ openingBalance: string | number | null; closingBalance: string | number | null }>
      >(
        `SELECT apb."opening_balance" AS "openingBalance", apb."closing_balance" AS "closingBalance"
         FROM "account_period_balances" apb
         INNER JOIN "accounts" account ON account."id" = apb."account_id"
         WHERE account."user_id" = $1
           AND account."is_cash_or_bank" = true
           AND apb."period_id" = $2`,
        [userId, periodId],
      );

    return rows.reduce((sum, row) => {
      const value = useClosingFallback
        ? (row.openingBalance ?? row.closingBalance ?? 0)
        : (row.openingBalance ?? 0);
      return sum + Number(value);
    }, 0);
  }
}
