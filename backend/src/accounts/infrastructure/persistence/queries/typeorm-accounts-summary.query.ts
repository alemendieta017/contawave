import { Injectable } from '@nestjs/common';
import { EntityManager, FindOptionsWhere } from 'typeorm';
import { CurrencySummary, getAccountCapabilities } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../../currencies/application/services/user-currency.service';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  AccountListItem,
  AccountsSummaryQueryPort,
  CreateAccountBalanceTransactionParams,
  SummaryCalculationInputs,
} from '../../../application/ports/accounts-summary-query.port';
import { AccountEntity } from '../entities/account.entity';

const LIABILITY_ENTITY_QUERIES = {
  loans: `SELECT "id", "liability_account_id" AS "liabilityAccountId" FROM "loans" WHERE "user_id" = $1`,
  credit_cards: `SELECT "id", "liability_account_id" AS "liabilityAccountId" FROM "credit_cards" WHERE "user_id" = $1`,
} as const;

@Injectable()
export class TypeOrmAccountsSummaryQuery extends AccountsSummaryQueryPort {
  constructor(
    private readonly txManager: TypeOrmTransactionManager,
    private readonly userCurrencyService: UserCurrencyService,
  ) {
    super();
  }

  async listAccountsWithDetails(userId: string, status?: string): Promise<AccountListItem[]> {
    const manager = this.txManager.getManager();
    const where: FindOptionsWhere<AccountEntity> = { userId };
    if (status === 'INACTIVE') {
      where.status = 'INACTIVE';
    } else if (status !== 'ALL') {
      where.status = 'ACTIVE';
    }

    const accounts = await manager.find(AccountEntity, {
      where,
      relations: ['currency'],
      order: { name: 'ASC' },
    });

    const creditCardIdByLiabilityAccountId = accounts.some(
      (acc) => acc.controlType === 'CREDIT_CARD',
    )
      ? await this.loadLiabilityEntityMap(manager, 'credit_cards', userId)
      : new Map<string, string>();

    const hasCurrencies = accounts.some((acc) => Boolean(acc.currency));
    const currencyById = hasCurrencies
      ? new Map((await this.userCurrencyService.getCurrenciesForUser(userId)).map((c) => [c.id, c]))
      : null;

    return accounts.map((acc) => {
      const rawCurrency = acc.currency as unknown as CurrencySummary | undefined;
      const enrichedCurrency =
        acc.currency && currencyById
          ? (currencyById.get(acc.currencyId) ?? rawCurrency)
          : rawCurrency;
      return {
        id: acc.id,
        userId: acc.userId,
        name: acc.name,
        parentId: acc.parentId ?? null,
        type: acc.type,
        currencyId: acc.currencyId,
        ...(acc.currency ? { currency: enrichedCurrency } : {}),
        status: acc.status,
        isCashOrBank: acc.isCashOrBank,
        metadata: acc.metadata ?? null,
        systemRole: acc.systemRole ?? null,
        isControlAccount: Boolean(acc.isControlAccount),
        controlType: acc.controlType ?? null,
        capabilities: getAccountCapabilities(acc),
        linkedCreditCardId: creditCardIdByLiabilityAccountId.get(acc.id) || null,
      };
    });
  }

  async getSummaryCalculationInputs(userId: string): Promise<SummaryCalculationInputs> {
    const manager = this.txManager.getManager();
    const accounts = await manager.find(AccountEntity, {
      where: { userId },
      relations: ['currency'],
    });

    const loanIdByLiabilityAccountId = accounts.some((acc) => acc.controlType === 'LOAN')
      ? await this.loadLiabilityEntityMap(manager, 'loans', userId)
      : new Map<string, string>();

    const creditCardIdByLiabilityAccountId = accounts.some(
      (acc) => acc.controlType === 'CREDIT_CARD',
    )
      ? await this.loadLiabilityEntityMap(manager, 'credit_cards', userId)
      : new Map<string, string>();

    const closedPeriodRows = await manager.query<Array<{ id: string; endDate: string }>>(
      `SELECT "id", "end_date" AS "endDate" FROM "periods" WHERE "user_id" = $1 AND "status" = 'CLOSED' ORDER BY "end_date" DESC, "start_date" DESC LIMIT 1`,
      [userId],
    );
    const latestClosedPeriod = closedPeriodRows[0] ?? null;

    const baseBalances = latestClosedPeriod
      ? await this.loadPeriodClosingBalances(manager, latestClosedPeriod.id)
      : new Map<string, number>();

    const incrementalSums = await this.loadIncrementalSums(manager, userId, latestClosedPeriod);

    return {
      accounts: accounts.map((acc) => ({
        id: acc.id,
        name: acc.name,
        type: acc.type,
        currencyId: acc.currencyId,
        currencyCode: acc.currency?.code || '',
        currencySymbol: acc.currency?.symbol || '',
        decimalPlaces: acc.currency?.decimalPlaces ?? 2,
        parentId: acc.parentId ?? null,
        status: acc.status,
        isCashOrBank: acc.isCashOrBank,
        systemRole: acc.systemRole ?? null,
        isControlAccount: Boolean(acc.isControlAccount),
        controlType: acc.controlType ?? null,
      })),
      loanIdByLiabilityAccountId,
      creditCardIdByLiabilityAccountId,
      baseBalances,
      incrementalSums,
    };
  }

  private async loadLiabilityEntityMap(
    manager: EntityManager,
    table: keyof typeof LIABILITY_ENTITY_QUERIES,
    userId: string,
  ): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const rows = await manager.query<Array<{ id: string; liabilityAccountId: string }>>(
      LIABILITY_ENTITY_QUERIES[table],
      [userId],
    );
    for (const row of rows) {
      if (row?.id && row?.liabilityAccountId) {
        result.set(row.liabilityAccountId, row.id);
      }
    }
    return result;
  }

  private async loadPeriodClosingBalances(
    manager: EntityManager,
    periodId: string,
  ): Promise<Map<string, number>> {
    const baseBalances = new Map<string, number>();
    const periodBalances = await manager.query<
      Array<{ accountId: string; closingBalance: string | number }>
    >(
      `SELECT "account_id" AS "accountId", "closing_balance" AS "closingBalance" FROM "account_period_balances" WHERE "period_id" = $1`,
      [periodId],
    );
    for (const bal of periodBalances) {
      baseBalances.set(bal.accountId, Number(bal.closingBalance || 0));
    }
    return baseBalances;
  }

  private async loadIncrementalSums(
    manager: EntityManager,
    userId: string,
    latestClosedPeriod: { id: string; endDate: string } | null,
  ): Promise<Record<string, { DEBIT: number; CREDIT: number }>> {
    const rawSums = latestClosedPeriod
      ? await manager.query<
          Array<{ accountId: string; entryType: 'DEBIT' | 'CREDIT'; sum: string | number }>
        >(
          `SELECT entry."account_id" AS "accountId", entry."entry_type" AS "entryType", SUM(entry."amount_base") AS "sum"
           FROM "journal_entries" entry
           INNER JOIN "transactions" tx ON tx."id" = entry."transaction_id" AND tx."user_id" = $1
           WHERE tx."accounting_date" > $2
           GROUP BY entry."account_id", entry."entry_type"`,
          [userId, latestClosedPeriod.endDate],
        )
      : await manager.query<
          Array<{ accountId: string; entryType: 'DEBIT' | 'CREDIT'; sum: string | number }>
        >(
          `SELECT entry."account_id" AS "accountId", entry."entry_type" AS "entryType", SUM(entry."amount_base") AS "sum"
           FROM "journal_entries" entry
           INNER JOIN "transactions" tx ON tx."id" = entry."transaction_id" AND tx."user_id" = $1
           GROUP BY entry."account_id", entry."entry_type"`,
          [userId],
        );

    const incrementalSums: Record<string, { DEBIT: number; CREDIT: number }> = {};
    for (const row of rawSums) {
      const accId = row.accountId;
      const type = row.entryType;
      const sum = Number(row.sum || 0);
      if (!incrementalSums[accId]) {
        incrementalSums[accId] = { DEBIT: 0, CREDIT: 0 };
      }
      incrementalSums[accId][type] = sum;
    }
    return incrementalSums;
  }

  async getAccountEntrySums(
    userId: string,
    accountId: string,
  ): Promise<{ debits: number; credits: number }> {
    const rawSums = await this.txManager
      .getManager()
      .query<Array<{ entryType: 'DEBIT' | 'CREDIT'; sum: string | number }>>(
        `SELECT entry."entry_type" AS "entryType", SUM(entry."amount") AS "sum"
       FROM "journal_entries" entry
       INNER JOIN "transactions" tx ON tx."id" = entry."transaction_id" AND tx."user_id" = $1
       WHERE entry."account_id" = $2
       GROUP BY entry."entry_type"`,
        [userId, accountId],
      );

    let debits = 0;
    let credits = 0;
    for (const row of rawSums) {
      if (row.entryType === 'DEBIT') {
        debits = Number(row.sum || 0);
      } else if (row.entryType === 'CREDIT') {
        credits = Number(row.sum || 0);
      }
    }

    return { debits, credits };
  }

  async createBalanceTransaction(
    params: CreateAccountBalanceTransactionParams,
  ): Promise<{ transactionId: string }> {
    const manager = this.txManager.getManager();
    const txRows = await manager.query<Array<{ id: string }>>(
      `INSERT INTO "transactions" ("user_id", "accounting_date", "description", "origin_module")
       VALUES ($1, $2, $3, 'MANUAL')
       RETURNING "id"`,
      [params.userId, params.accountingDate, params.description],
    );
    const transactionId = txRows[0].id;

    for (const entry of params.entries) {
      await manager.query(
        `INSERT INTO "journal_entries" ("transaction_id", "account_id", "entry_type", "amount", "amount_base", "rate_at_date")
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          transactionId,
          entry.accountId,
          entry.entryType,
          entry.amount,
          entry.amountBase,
          entry.rateAtDate,
        ],
      );
    }

    return { transactionId };
  }
}
