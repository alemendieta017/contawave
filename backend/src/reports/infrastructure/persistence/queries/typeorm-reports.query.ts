import { Injectable } from '@nestjs/common';
import {
  CashFlowDirection,
  ControlAccountType,
  FlowIntention,
  SystemRole,
} from '@sistema-contable/shared';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  AccountClosingBalanceRecord,
  AccountEntryTypeSum,
  CategoryStatSumRow,
  ExcelTransactionRecord,
  NetWorthPeriodRawRow,
  ReconstructedBalanceRecord,
  ReportAccountRecord,
  ReportAccountType,
  ReportBudgetItemRecord,
  ReportCommitmentBreakdownRecord,
  ReportPeriodBalanceRecord,
  ReportPeriodBalanceWithAccountRecord,
  ReportPeriodRecord,
  ReportsQueryPort,
  ReportTransactionRecord,
  SettlementCategoryMeta,
} from '../../../application/ports/reports-query.port';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PERIOD_NAME_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

@Injectable()
export class TypeOrmReportsQuery extends ReportsQueryPort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findPeriodByIdOrName(
    userId: string,
    periodIdOrName: string,
  ): Promise<ReportPeriodRecord | null> {
    const manager = this.txManager.getManager();
    if (UUID_REGEX.test(periodIdOrName)) {
      const rows = await manager.query<ReportPeriodRecord[]>(
        `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
         FROM "periods"
         WHERE "id" = $1 AND "user_id" = $2
         LIMIT 1`,
        [periodIdOrName, userId],
      );
      if (rows[0]) {
        return rows[0];
      }
    }

    if (PERIOD_NAME_REGEX.test(periodIdOrName)) {
      const rows = await manager.query<ReportPeriodRecord[]>(
        `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
         FROM "periods"
         WHERE "name" = $1 AND "user_id" = $2
         LIMIT 1`,
        [periodIdOrName, userId],
      );
      return rows[0] ?? null;
    }

    return null;
  }

  async findPeriodsByIdsOrNames(
    userId: string,
    periodIdsOrNames: string[],
  ): Promise<ReportPeriodRecord[]> {
    if (periodIdsOrNames.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const uuidInputs = periodIdsOrNames.filter((v) => UUID_REGEX.test(v));
    const byId =
      uuidInputs.length > 0
        ? await manager.query<ReportPeriodRecord[]>(
            `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
             FROM "periods"
             WHERE "user_id" = $1 AND "id" = ANY($2::uuid[])`,
            [userId, uuidInputs],
          )
        : [];

    const foundIds = new Set(byId.map((p) => p.id));
    const missingInputs = periodIdsOrNames.filter((v) => !foundIds.has(v));

    const byName =
      missingInputs.length > 0
        ? await manager.query<ReportPeriodRecord[]>(
            `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
             FROM "periods"
             WHERE "user_id" = $1 AND "name" = ANY($2::text[])`,
            [userId, missingInputs],
          )
        : [];

    const merged = new Map<string, ReportPeriodRecord>();
    for (const p of [...byId, ...byName]) {
      merged.set(p.id, p);
    }
    return Array.from(merged.values());
  }

  async findPeriodContainingDate(userId: string, date: string): Promise<ReportPeriodRecord | null> {
    const rows = await this.txManager.getManager().query<ReportPeriodRecord[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1 AND "start_date" <= $2 AND "end_date" >= $2
       LIMIT 1`,
      [userId, date],
    );
    return rows[0] ?? null;
  }

  async findLatestPeriodBeforeDate(
    userId: string,
    date: string,
  ): Promise<ReportPeriodRecord | null> {
    const rows = await this.txManager.getManager().query<ReportPeriodRecord[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1 AND "end_date" < $2
       ORDER BY "end_date" DESC
       LIMIT 1`,
      [userId, date],
    );
    return rows[0] ?? null;
  }

  async findLatestClosedPeriod(userId: string): Promise<ReportPeriodRecord | null> {
    const rows = await this.txManager.getManager().query<ReportPeriodRecord[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1 AND "status" = 'CLOSED'
       ORDER BY "end_date" DESC
       LIMIT 1`,
      [userId],
    );
    return rows[0] ?? null;
  }

  async findAllPeriodsOrdered(userId: string): Promise<ReportPeriodRecord[]> {
    return this.txManager.getManager().query<ReportPeriodRecord[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1
       ORDER BY "start_date" ASC`,
      [userId],
    );
  }

  async findPeriodByStartOrName(
    userId: string,
    startDate: string,
    name: string,
  ): Promise<ReportPeriodRecord | null> {
    const rows = await this.txManager.getManager().query<ReportPeriodRecord[]>(
      `SELECT "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"
       FROM "periods"
       WHERE "user_id" = $1 AND ("start_date" = $2 OR "name" = $3)
       LIMIT 1`,
      [userId, startDate, name],
    );
    return rows[0] ?? null;
  }

  async ensureMonthlyPeriods(userId: string, periodNames: string[]): Promise<ReportPeriodRecord[]> {
    const manager = this.txManager.getManager();
    const existing = await this.findAllPeriodsOrdered(userId);
    const existingMap = new Map<string, ReportPeriodRecord>();
    for (const p of existing) {
      existingMap.set(p.name, p);
    }

    const periods: ReportPeriodRecord[] = [];
    for (const pName of periodNames) {
      const found = existingMap.get(pName);
      if (found) {
        periods.push(found);
      } else {
        const [y, m] = pName.split('-').map(Number);
        const pStart = `${y}-${String(m).padStart(2, '0')}-01`;
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const pEnd = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

        const inserted = await manager.query<ReportPeriodRecord[]>(
          `INSERT INTO "periods" ("user_id", "name", "start_date", "end_date", "status")
           VALUES ($1, $2, $3, $4, 'PLANNING')
           ON CONFLICT ("user_id", "name") DO UPDATE SET "name" = EXCLUDED."name"
           RETURNING "id", "user_id" AS "userId", "name", "start_date"::text AS "startDate", "end_date"::text AS "endDate", "status"`,
          [userId, pName, pStart, pEnd],
        );
        const newPeriod = inserted[0];
        existingMap.set(pName, newPeriod);
        periods.push(newPeriod);
      }
    }

    return periods;
  }

  async findUserAccounts(
    userId: string,
    types?: ReportAccountType[],
  ): Promise<ReportAccountRecord[]> {
    const manager = this.txManager.getManager();
    if (types && types.length > 0) {
      return manager.query<ReportAccountRecord[]>(
        `SELECT "id", "user_id" AS "userId", "name", "parent_id" AS "parentId", "type", "status",
                "is_cash_or_bank" AS "isCashOrBank", "system_role" AS "systemRole",
                "is_control_account" AS "isControlAccount", "control_type" AS "controlType"
         FROM "accounts"
         WHERE "user_id" = $1 AND "type" = ANY($2::text[])`,
        [userId, types],
      );
    }

    return manager.query<ReportAccountRecord[]>(
      `SELECT "id", "user_id" AS "userId", "name", "parent_id" AS "parentId", "type", "status",
              "is_cash_or_bank" AS "isCashOrBank", "system_role" AS "systemRole",
              "is_control_account" AS "isControlAccount", "control_type" AS "controlType"
       FROM "accounts"
       WHERE "user_id" = $1`,
      [userId],
    );
  }

  async findAccountPeriodBalances(periodId: string): Promise<ReportPeriodBalanceRecord[]> {
    const rows = await this.txManager.getManager().query<
      Array<{
        accountId: string;
        periodId: string;
        openingBalance: string | number;
        totalDebits: string | number;
        totalCredits: string | number;
        closingBalance: string | number;
      }>
    >(
      `SELECT "account_id" AS "accountId", "period_id" AS "periodId",
              "opening_balance" AS "openingBalance", "total_debits" AS "totalDebits",
              "total_credits" AS "totalCredits", "closing_balance" AS "closingBalance"
       FROM "account_period_balances"
       WHERE "period_id" = $1`,
      [periodId],
    );

    return rows.map((r) => ({
      accountId: r.accountId,
      periodId: r.periodId,
      openingBalance: Number(r.openingBalance || 0),
      totalDebits: Number(r.totalDebits || 0),
      totalCredits: Number(r.totalCredits || 0),
      closingBalance: Number(r.closingBalance || 0),
    }));
  }

  async findAccountPeriodBalancesWithAccounts(
    periodId: string,
    onlyCashOrBank = false,
  ): Promise<ReportPeriodBalanceWithAccountRecord[]> {
    const rows = await this.txManager.getManager().query<
      Array<{
        accountId: string;
        periodId: string;
        openingBalance: string | number;
        totalDebits: string | number;
        totalCredits: string | number;
        closingBalance: string | number;
        accId: string;
        accName: string;
        accType: ReportAccountType;
        accIsCashOrBank: boolean;
      }>
    >(
      `SELECT apb."account_id" AS "accountId", apb."period_id" AS "periodId",
              apb."opening_balance" AS "openingBalance", apb."total_debits" AS "totalDebits",
              apb."total_credits" AS "totalCredits", apb."closing_balance" AS "closingBalance",
              a."id" AS "accId", a."name" AS "accName", a."type" AS "accType",
              a."is_cash_or_bank" AS "accIsCashOrBank"
       FROM "account_period_balances" apb
       INNER JOIN "accounts" a ON a."id" = apb."account_id"
       WHERE apb."period_id" = $1${onlyCashOrBank ? ' AND a."is_cash_or_bank" = true' : ''}`,
      [periodId],
    );

    return rows.map((r) => ({
      accountId: r.accountId,
      periodId: r.periodId,
      openingBalance: Number(r.openingBalance || 0),
      totalDebits: Number(r.totalDebits || 0),
      totalCredits: Number(r.totalCredits || 0),
      closingBalance: Number(r.closingBalance || 0),
      account: {
        id: r.accId,
        name: r.accName,
        type: r.accType,
        isCashOrBank: Boolean(r.accIsCashOrBank),
      },
    }));
  }

  async findLatestCashClosingBalancesBeforeDate(
    userId: string,
    beforeStartDate: string,
    accountIds?: string[],
  ): Promise<AccountClosingBalanceRecord[]> {
    if (accountIds !== undefined && accountIds.length === 0) {
      return [];
    }

    const params: unknown[] = [userId, beforeStartDate];
    let accountFilterSql = '';
    if (accountIds !== undefined) {
      params.push(accountIds);
      accountFilterSql = ' AND apb."account_id" = ANY($3::uuid[])';
    }

    const rows = await this.txManager.getManager().query<
      Array<{
        accountId: string;
        closingBalance: string | number;
      }>
    >(
      `SELECT DISTINCT ON (apb."account_id")
              apb."account_id" AS "accountId",
              apb."closing_balance" AS "closingBalance"
       FROM "account_period_balances" apb
       INNER JOIN "periods" p ON p."id" = apb."period_id"
       INNER JOIN "accounts" a ON a."id" = apb."account_id"
       WHERE p."user_id" = $1
         AND a."user_id" = $1
         AND a."is_cash_or_bank" = true
         AND p."start_date" < $2::date${accountFilterSql}
       ORDER BY apb."account_id", p."start_date" DESC, p."name" DESC`,
      params,
    );

    return rows.map((r) => ({
      accountId: r.accountId,
      closingBalance: Number(r.closingBalance || 0),
    }));
  }

  async sumJournalEntriesByAccountAndType(
    userId: string,
    options: { startDate?: string; exclusiveStartDate?: string; endDate: string },
  ): Promise<AccountEntryTypeSum[]> {
    const conditions: string[] = ['tx."user_id" = $1'];
    const params: unknown[] = [userId];

    if (options.startDate !== undefined) {
      params.push(options.startDate);
      conditions.push(`tx."accounting_date" >= $${params.length}`);
    }
    if (options.exclusiveStartDate !== undefined) {
      params.push(options.exclusiveStartDate);
      conditions.push(`tx."accounting_date" > $${params.length}`);
    }
    params.push(options.endDate);
    conditions.push(`tx."accounting_date" <= $${params.length}`);

    const rows = await this.txManager.getManager().query<
      Array<{
        accountId: string;
        entryType: 'DEBIT' | 'CREDIT';
        total: string | number;
      }>
    >(
      `SELECT entry."account_id" AS "accountId",
              entry."entry_type" AS "entryType",
              SUM(CAST(entry."amount_base" AS DECIMAL)) AS "total"
       FROM "journal_entries" entry
       INNER JOIN "transactions" tx ON tx."id" = entry."transaction_id"
       WHERE ${conditions.join(' AND ')}
       GROUP BY entry."account_id", entry."entry_type"`,
      params,
    );

    return rows.map((r) => ({
      accountId: r.accountId,
      entryType: r.entryType,
      total: Number(r.total || 0),
    }));
  }

  async findCommitmentsForBreakdown(userId: string): Promise<ReportCommitmentBreakdownRecord[]> {
    const manager = this.txManager.getManager();
    const commitments = await manager.query<
      Array<{
        id: string;
        contactId: string;
        contactName: string | null;
        controlAccountId: string;
        initialAccountingDate: string | null;
      }>
    >(
      `SELECT c."id", c."contact_id" AS "contactId", ct."name" AS "contactName",
              c."control_account_id" AS "controlAccountId",
              tx."accounting_date"::text AS "initialAccountingDate"
       FROM "commitments" c
       LEFT JOIN "contacts" ct ON ct."id" = c."contact_id"
       LEFT JOIN "transactions" tx ON tx."id" = c."initial_transaction_id"
       WHERE c."user_id" = $1`,
      [userId],
    );

    if (commitments.length === 0) {
      return [];
    }

    const commitmentIds = commitments.map((c) => c.id);
    const installments = await manager.query<
      Array<{
        id: string;
        commitmentId: string;
        amount: string | number;
        dueDate: string | null;
      }>
    >(
      `SELECT "id", "commitment_id" AS "commitmentId", "amount", "due_date"::text AS "dueDate"
       FROM "commitment_installments"
       WHERE "commitment_id" = ANY($1::uuid[])`,
      [commitmentIds],
    );

    const installmentIds = installments.map((i) => i.id);
    const settlements =
      installmentIds.length > 0
        ? await manager.query<
            Array<{
              installmentId: string;
              amount: string | number;
              settledAt: string;
            }>
          >(
            `SELECT "installment_id" AS "installmentId", "amount", "settled_at"::text AS "settledAt"
             FROM "commitment_settlements"
             WHERE "installment_id" = ANY($1::uuid[])`,
            [installmentIds],
          )
        : [];

    const settlementsByInstallment = new Map<
      string,
      Array<{ amount: number; settledAt: string }>
    >();
    for (const s of settlements) {
      const list = settlementsByInstallment.get(s.installmentId) ?? [];
      list.push({ amount: Number(s.amount || 0), settledAt: s.settledAt });
      settlementsByInstallment.set(s.installmentId, list);
    }

    const installmentsByCommitment = new Map<
      string,
      ReportCommitmentBreakdownRecord['installments']
    >();
    for (const inst of installments) {
      const list = installmentsByCommitment.get(inst.commitmentId) ?? [];
      list.push({
        amount: Number(inst.amount || 0),
        dueDate: inst.dueDate,
        settlements: settlementsByInstallment.get(inst.id) ?? [],
      });
      installmentsByCommitment.set(inst.commitmentId, list);
    }

    return commitments.map((c) => ({
      contactId: c.contactId,
      contactName: c.contactName || 'Contacto',
      controlAccountId: c.controlAccountId,
      initialAccountingDate: c.initialAccountingDate,
      installments: installmentsByCommitment.get(c.id) ?? [],
    }));
  }

  async findBudgetItemsForPeriod(
    userId: string,
    periodId: string,
  ): Promise<ReportBudgetItemRecord[]> {
    const rows = await this.txManager.getManager().query<
      Array<{
        accountId: string;
        amount: string | number;
        cashFlowDirection: CashFlowDirection | null;
        flowIntention: FlowIntention | null;
        accId: string;
        accName: string;
        accType: ReportAccountType;
        accSystemRole: SystemRole | null;
        accParentId: string | null;
      }>
    >(
      `SELECT bi."account_id" AS "accountId",
              bi."amount" AS "amount",
              bi."cash_flow_direction" AS "cashFlowDirection",
              bi."flow_intention" AS "flowIntention",
              a."id" AS "accId",
              a."name" AS "accName",
              a."type" AS "accType",
              a."system_role" AS "accSystemRole",
              a."parent_id" AS "accParentId"
       FROM "budget_items" bi
       INNER JOIN "budgets" b ON b."id" = bi."budget_id"
       INNER JOIN "accounts" a ON a."id" = bi."account_id"
       WHERE b."period_id" = $1 AND b."user_id" = $2`,
      [periodId, userId],
    );

    return rows.map((r) => ({
      accountId: r.accountId,
      amount: Number(r.amount || 0),
      cashFlowDirection: r.cashFlowDirection,
      flowIntention: r.flowIntention,
      account: {
        id: r.accId,
        name: r.accName,
        type: r.accType,
        systemRole: r.accSystemRole,
        parentId: r.accParentId,
      },
    }));
  }

  async findTransactionsWithEntriesInRange(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<ReportTransactionRecord[]> {
    const manager = this.txManager.getManager();
    const txs = await manager.query<Array<{ id: string; accountingDate: string }>>(
      `SELECT "id", "accounting_date"::text AS "accountingDate"
       FROM "transactions"
       WHERE "user_id" = $1 AND "accounting_date" >= $2 AND "accounting_date" <= $3`,
      [userId, startDate, endDate],
    );

    if (txs.length === 0) {
      return [];
    }

    const txIds = txs.map((t) => t.id);
    const entries = await manager.query<
      Array<{
        transactionId: string;
        accountId: string;
        entryType: 'DEBIT' | 'CREDIT';
        amountBase: string | number;
        accId: string;
        accType: ReportAccountType;
        accIsCashOrBank: boolean;
        accControlType: ControlAccountType | null;
      }>
    >(
      `SELECT je."transaction_id" AS "transactionId",
              je."account_id" AS "accountId",
              je."entry_type" AS "entryType",
              je."amount_base" AS "amountBase",
              a."id" AS "accId",
              a."type" AS "accType",
              a."is_cash_or_bank" AS "accIsCashOrBank",
              a."control_type" AS "accControlType"
       FROM "journal_entries" je
       INNER JOIN "accounts" a ON a."id" = je."account_id"
       WHERE je."transaction_id" = ANY($1::uuid[])`,
      [txIds],
    );

    const entriesByTx = new Map<string, ReportTransactionRecord['entries']>();
    for (const e of entries) {
      const list = entriesByTx.get(e.transactionId) ?? [];
      list.push({
        accountId: e.accountId,
        entryType: e.entryType,
        amountBase: Number(e.amountBase || 0),
        account: {
          id: e.accId,
          type: e.accType,
          isCashOrBank: Boolean(e.accIsCashOrBank),
          controlType: e.accControlType,
        },
      });
      entriesByTx.set(e.transactionId, list);
    }

    return txs.map((tx) => ({
      id: tx.id,
      accountingDate: tx.accountingDate,
      entries: entriesByTx.get(tx.id) ?? [],
    }));
  }

  async findSettlementCategoryMetaByTransactionIds(
    txIds: string[],
  ): Promise<SettlementCategoryMeta[]> {
    if (txIds.length === 0) {
      return [];
    }
    return this.txManager.getManager().query<SettlementCategoryMeta[]>(
      `SELECT cs."transaction_id" AS "transactionId",
              c."category_account_id" AS "categoryAccountId",
              c."control_account_id" AS "controlAccountId",
              c."direction" AS "direction"
       FROM "commitment_settlements" cs
       INNER JOIN "commitment_installments" ci ON ci."id" = cs."installment_id"
       INNER JOIN "commitments" c ON c."id" = ci."commitment_id"
       WHERE cs."transaction_id" = ANY($1::uuid[])`,
      [txIds],
    );
  }

  async findExcludedCardStructuralTxIds(userId: string): Promise<Set<string>> {
    const excluded = new Set<string>();
    const manager = this.txManager.getManager();
    const cards = await manager.query<Array<{ id: string; openingTransactionId: string | null }>>(
      `SELECT "id", "opening_transaction_id" AS "openingTransactionId"
       FROM "credit_cards"
       WHERE "user_id" = $1`,
      [userId],
    );

    if (cards.length === 0) {
      return excluded;
    }

    const cardIds = cards.map((card) => {
      if (card.openingTransactionId) excluded.add(card.openingTransactionId);
      return card.id;
    });

    await this.collectExcludedStatementTxIds(manager, cardIds, excluded);
    await this.collectExcludedPlanTxIds(manager, cardIds, excluded);
    return excluded;
  }

  private async collectExcludedStatementTxIds(
    manager: ReturnType<TypeOrmTransactionManager['getManager']>,
    cardIds: string[],
    excluded: Set<string>,
  ): Promise<void> {
    const statements = await manager.query<
      Array<{
        closingChargesTransactionId: string | null;
        balanceAdjustmentTransactionId: string | null;
      }>
    >(
      `SELECT "closing_charges_transaction_id" AS "closingChargesTransactionId",
              "balance_adjustment_transaction_id" AS "balanceAdjustmentTransactionId"
       FROM "credit_card_statements"
       WHERE "credit_card_id" = ANY($1::uuid[])`,
      [cardIds],
    );
    for (const st of statements) {
      if (st.closingChargesTransactionId) excluded.add(st.closingChargesTransactionId);
      if (st.balanceAdjustmentTransactionId) excluded.add(st.balanceAdjustmentTransactionId);
    }
  }

  private async collectExcludedPlanTxIds(
    manager: ReturnType<TypeOrmTransactionManager['getManager']>,
    cardIds: string[],
    excluded: Set<string>,
  ): Promise<void> {
    const plans = await manager.query<
      Array<{
        id: string;
        decayFeeTransactionId: string | null;
        isPreexisting: boolean;
        purchaseTransactionId: string | null;
      }>
    >(
      `SELECT "id",
              "decay_fee_transaction_id" AS "decayFeeTransactionId",
              "is_preexisting" AS "isPreexisting",
              "purchase_transaction_id" AS "purchaseTransactionId"
       FROM "credit_card_installment_plans"
       WHERE "credit_card_id" = ANY($1::uuid[])`,
      [cardIds],
    );

    const planIds: string[] = [];
    for (const p of plans) {
      planIds.push(p.id);
      if (p.decayFeeTransactionId) excluded.add(p.decayFeeTransactionId);
      if (p.isPreexisting && p.purchaseTransactionId) excluded.add(p.purchaseTransactionId);
    }

    if (planIds.length === 0) return;

    const insts = await manager.query<
      Array<{
        interestTransactionId: string | null;
        chargesTransactionIdsJson: Record<string, string> | null;
      }>
    >(
      `SELECT "interest_transaction_id" AS "interestTransactionId",
              "charges_transaction_ids_json" AS "chargesTransactionIdsJson"
       FROM "credit_card_installments"
       WHERE "plan_id" = ANY($1::uuid[])`,
      [planIds],
    );
    for (const inst of insts) {
      if (inst.interestTransactionId) excluded.add(inst.interestTransactionId);
      for (const txId of Object.values(inst.chargesTransactionIdsJson || {})) {
        if (txId) excluded.add(txId);
      }
    }
  }

  async findAllTransactionsWithEntriesOrdered(userId: string): Promise<ReportTransactionRecord[]> {
    const manager = this.txManager.getManager();
    const txs = await manager.query<Array<{ id: string; accountingDate: string }>>(
      `SELECT "id", "accounting_date"::text AS "accountingDate"
       FROM "transactions"
       WHERE "user_id" = $1
       ORDER BY "accounting_date" ASC`,
      [userId],
    );

    if (txs.length === 0) {
      return [];
    }

    const txIds = txs.map((t) => t.id);
    const entries = await manager.query<
      Array<{
        transactionId: string;
        accountId: string;
        entryType: 'DEBIT' | 'CREDIT';
        amountBase: string | number;
      }>
    >(
      `SELECT "transaction_id" AS "transactionId",
              "account_id" AS "accountId",
              "entry_type" AS "entryType",
              "amount_base" AS "amountBase"
       FROM "journal_entries"
       WHERE "transaction_id" = ANY($1::uuid[])`,
      [txIds],
    );

    const entriesByTx = new Map<string, ReportTransactionRecord['entries']>();
    for (const e of entries) {
      const list = entriesByTx.get(e.transactionId) ?? [];
      list.push({
        accountId: e.accountId,
        entryType: e.entryType,
        amountBase: Number(e.amountBase || 0),
      });
      entriesByTx.set(e.transactionId, list);
    }

    return txs.map((tx) => ({
      id: tx.id,
      accountingDate: tx.accountingDate,
      entries: entriesByTx.get(tx.id) ?? [],
    }));
  }

  async deleteAllAccountPeriodBalancesForUser(userId: string): Promise<void> {
    await this.txManager.getManager().query(
      `DELETE FROM "account_period_balances"
       WHERE "period_id" IN (SELECT p."id" FROM "periods" p WHERE p."user_id" = $1)`,
      [userId],
    );
  }

  async saveReconstructedBalances(balances: ReconstructedBalanceRecord[]): Promise<void> {
    if (balances.length === 0) {
      return;
    }

    const manager = this.txManager.getManager();
    const chunkSize = 500;

    for (let offset = 0; offset < balances.length; offset += chunkSize) {
      const chunk = balances.slice(offset, offset + chunkSize);
      const valuesSql: string[] = [];
      const params: unknown[] = [];

      for (let i = 0; i < chunk.length; i++) {
        const b = chunk[i];
        const baseIdx = i * 6;
        valuesSql.push(
          `($${baseIdx + 1}, $${baseIdx + 2}, $${baseIdx + 3}, $${baseIdx + 4}, $${baseIdx + 5}, $${baseIdx + 6})`,
        );
        params.push(
          b.accountId,
          b.periodId,
          b.openingBalance,
          b.totalDebits,
          b.totalCredits,
          b.closingBalance,
        );
      }

      await manager.query(
        `INSERT INTO "account_period_balances" (
           "account_id", "period_id", "opening_balance", "total_debits", "total_credits", "closing_balance"
         ) VALUES ${valuesSql.join(', ')}`,
        params,
      );
    }
  }

  async sumCategoryEntries(
    userId: string,
    startDate: string,
    endDate: string,
    accountType: 'INCOME' | 'EXPENSE',
    entryType: 'DEBIT' | 'CREDIT',
  ): Promise<CategoryStatSumRow[]> {
    const rows = await this.txManager.getManager().query<
      Array<{
        accountId: string;
        accountName: string;
        sum: string | number;
      }>
    >(
      `SELECT entry."account_id" AS "accountId",
              acc."name" AS "accountName",
              SUM(entry."amount_base") AS "sum"
       FROM "journal_entries" entry
       INNER JOIN "transactions" tx ON tx."id" = entry."transaction_id"
       INNER JOIN "accounts" acc ON acc."id" = entry."account_id"
       WHERE tx."user_id" = $1
         AND acc."type" = $2
         AND tx."accounting_date" >= $3
         AND tx."accounting_date" <= $4
         AND entry."entry_type" = $5
       GROUP BY entry."account_id", acc."name"`,
      [userId, accountType, startDate, endDate, entryType],
    );

    return rows.map((r) => ({
      accountId: r.accountId,
      accountName: r.accountName,
      sum: Number(r.sum || 0),
    }));
  }

  async getNetWorthHistory(
    userId: string,
    startPeriod?: string,
    endPeriod?: string,
  ): Promise<NetWorthPeriodRawRow[]> {
    const conditions = ['period."user_id" = $1'];
    const params: unknown[] = [userId];

    if (startPeriod) {
      params.push(startPeriod);
      conditions.push(`period."name" >= $${params.length}`);
    }
    if (endPeriod) {
      params.push(endPeriod);
      conditions.push(`period."name" <= $${params.length}`);
    }

    const rows = await this.txManager.getManager().query<
      Array<{
        period: string;
        date: string;
        assets: string | number;
        liabilities: string | number;
      }>
    >(
      `SELECT period."name" AS "period",
              period."end_date"::text AS "date",
              SUM(CASE WHEN account."type" = 'ASSET' THEN CAST(balance."closing_balance" AS DECIMAL) ELSE 0 END) AS "assets",
              SUM(CASE WHEN account."type" = 'LIABILITY' THEN CAST(balance."closing_balance" AS DECIMAL) ELSE 0 END) AS "liabilities"
       FROM "periods" period
       LEFT JOIN "account_period_balances" balance ON balance."period_id" = period."id"
       LEFT JOIN "accounts" account ON account."id" = balance."account_id"
       WHERE ${conditions.join(' AND ')}
       GROUP BY period."id", period."name", period."end_date", period."start_date"
       ORDER BY period."start_date" ASC, period."name" ASC`,
      params,
    );

    return rows.map((r) => ({
      period: r.period,
      date: r.date,
      assets: Number(r.assets || 0),
      liabilities: Number(r.liabilities || 0),
    }));
  }

  async findTransactionsForExcelExport(userId: string): Promise<ExcelTransactionRecord[]> {
    const manager = this.txManager.getManager();
    const txs = await manager.query<
      Array<{ id: string; accountingDate: string; description: string }>
    >(
      `SELECT "id", "accounting_date"::text AS "accountingDate", "description"
       FROM "transactions"
       WHERE "user_id" = $1
       ORDER BY "accounting_date" DESC`,
      [userId],
    );

    if (txs.length === 0) {
      return [];
    }

    const txIds = txs.map((t) => t.id);
    const entries = await manager.query<
      Array<{
        transactionId: string;
        amount: string | number;
        accountName: string;
        accountType: ReportAccountType;
        currencyCode: string | null;
      }>
    >(
      `SELECT je."transaction_id" AS "transactionId",
              je."amount" AS "amount",
              a."name" AS "accountName",
              a."type" AS "accountType",
              c."code" AS "currencyCode"
       FROM "journal_entries" je
       INNER JOIN "accounts" a ON a."id" = je."account_id"
       LEFT JOIN "currencies" c ON c."id" = a."currency_id"
       WHERE je."transaction_id" = ANY($1::uuid[])`,
      [txIds],
    );

    const entriesByTx = new Map<string, ExcelTransactionRecord['entries']>();
    for (const e of entries) {
      const list = entriesByTx.get(e.transactionId) ?? [];
      list.push({
        amount: Number(e.amount || 0),
        account: {
          name: e.accountName,
          type: e.accountType,
          currencyCode: e.currencyCode,
        },
      });
      entriesByTx.set(e.transactionId, list);
    }

    return txs.map((tx) => ({
      id: tx.id,
      accountingDate: tx.accountingDate,
      description: tx.description,
      entries: entriesByTx.get(tx.id) ?? [],
    }));
  }
}
