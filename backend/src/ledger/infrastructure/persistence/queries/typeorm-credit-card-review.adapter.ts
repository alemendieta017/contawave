import { Injectable } from '@nestjs/common';
import {
  CreditCardBalanceAdjustmentMetaDto,
  CreditCardClosingChargeItemDto,
  PersistedStatementSnapshot,
} from '@sistema-contable/shared';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  CreditCardReviewPort,
  CreditCardReviewRecord,
} from '../../../application/ports/credit-card-review.port';

interface CardRow {
  id: string;
  liabilityAccountId: string;
  openingDate: string;
  defaultClosingDay: number;
  defaultDueDay: number;
}

interface StatementRow {
  id: string;
  creditCardId: string;
  statementPeriod: string;
  closingDate: string;
  dueDate: string;
  nextClosingDate: string | null;
  nextDueDate: string | null;
  minimumPayment: string | number | null;
  closingChargesJson: CreditCardClosingChargeItemDto[] | null;
  closingChargesTransactionId: string | null;
  balanceAdjustmentTransactionId: string | null;
  balanceAdjustmentMetaJson: CreditCardBalanceAdjustmentMetaDto | null;
  closedAt: Date | string | null;
  closedByCatchup: boolean;
  needsReview: boolean;
  lastClosedTotal: string | number | null;
}

@Injectable()
export class TypeOrmCreditCardReviewAdapter extends CreditCardReviewPort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async getCycleOverridePeriod(transactionId: string): Promise<string | null> {
    const rows = await this.txManager.getManager().query<Array<{ targetStatementPeriod: string }>>(
      `SELECT "target_statement_period" AS "targetStatementPeriod"
         FROM "credit_card_transaction_cycle_overrides"
         WHERE "transaction_id" = $1
         LIMIT 1`,
      [transactionId],
    );
    return rows[0]?.targetStatementPeriod ?? null;
  }

  async findCardsWithStatementsByLiabilityAccounts(
    userId: string,
    liabilityAccountIds: string[],
  ): Promise<CreditCardReviewRecord[]> {
    if (liabilityAccountIds.length === 0) {
      return [];
    }

    const manager = this.txManager.getManager();
    const uniqueAccountIds = Array.from(new Set(liabilityAccountIds));
    const accountPlaceholders = uniqueAccountIds.map((_, idx) => `$${idx + 2}`).join(', ');

    const cards = await manager.query<CardRow[]>(
      `SELECT
         "id",
         "liability_account_id" AS "liabilityAccountId",
         "opening_date" AS "openingDate",
         "default_closing_day" AS "defaultClosingDay",
         "default_due_day" AS "defaultDueDay"
       FROM "credit_cards"
       WHERE "user_id" = $1 AND "liability_account_id" IN (${accountPlaceholders})`,
      [userId, ...uniqueAccountIds],
    );

    if (cards.length === 0) {
      return [];
    }

    const cardIds = cards.map((c) => c.id);
    const cardPlaceholders = cardIds.map((_, idx) => `$${idx + 1}`).join(', ');

    const statementRows = await manager.query<StatementRow[]>(
      `SELECT
         "id",
         "credit_card_id" AS "creditCardId",
         "statement_period" AS "statementPeriod",
         "closing_date" AS "closingDate",
         "due_date" AS "dueDate",
         "next_closing_date" AS "nextClosingDate",
         "next_due_date" AS "nextDueDate",
         "minimum_payment" AS "minimumPayment",
         "closing_charges_json" AS "closingChargesJson",
         "closing_charges_transaction_id" AS "closingChargesTransactionId",
         "balance_adjustment_transaction_id" AS "balanceAdjustmentTransactionId",
         "balance_adjustment_meta_json" AS "balanceAdjustmentMetaJson",
         "closed_at" AS "closedAt",
         "closed_by_catchup" AS "closedByCatchup",
         "needs_review" AS "needsReview",
         "last_closed_total" AS "lastClosedTotal"
       FROM "credit_card_statements"
       WHERE "credit_card_id" IN (${cardPlaceholders})`,
      cardIds,
    );

    const statementsByCardId = new Map<string, PersistedStatementSnapshot[]>();
    for (const st of statementRows) {
      const list = statementsByCardId.get(st.creditCardId) || [];
      list.push({
        id: st.id,
        statementPeriod: st.statementPeriod,
        closingDate: String(st.closingDate),
        dueDate: String(st.dueDate),
        nextClosingDate: st.nextClosingDate ? String(st.nextClosingDate) : null,
        nextDueDate: st.nextDueDate ? String(st.nextDueDate) : null,
        minimumPayment: st.minimumPayment !== null ? Number(st.minimumPayment) : null,
        closingCharges: Array.isArray(st.closingChargesJson) ? st.closingChargesJson : [],
        closingChargesTransactionId: st.closingChargesTransactionId || null,
        balanceAdjustmentTransactionId: st.balanceAdjustmentTransactionId || null,
        balanceAdjustmentAmount: 0,
        balanceAdjustmentMeta: st.balanceAdjustmentMetaJson || null,
        closedAt: st.closedAt ? new Date(st.closedAt).toISOString() : null,
        closedByCatchup: Boolean(st.closedByCatchup),
        needsReview: Boolean(st.needsReview),
        lastClosedTotal: st.lastClosedTotal !== null ? Number(st.lastClosedTotal) : null,
      });
      statementsByCardId.set(st.creditCardId, list);
    }

    return cards.map((card) => ({
      id: card.id,
      liabilityAccountId: card.liabilityAccountId,
      openingDate: String(card.openingDate),
      defaultClosingDay: Number(card.defaultClosingDay),
      defaultDueDay: Number(card.defaultDueDay),
      statements: statementsByCardId.get(card.id) || [],
    }));
  }

  async flagStatementsForReview(statementIds: string[]): Promise<void> {
    if (statementIds.length === 0) {
      return;
    }

    const uniqueIds = Array.from(new Set(statementIds));
    const placeholders = uniqueIds.map((_, idx) => `$${idx + 1}`).join(', ');

    await this.txManager.getManager().query(
      `UPDATE "credit_card_statements"
       SET "needs_review" = true
       WHERE "id" IN (${placeholders})`,
      uniqueIds,
    );
  }
}
