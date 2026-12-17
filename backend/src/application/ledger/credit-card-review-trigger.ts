import { EntityManager } from 'typeorm';
import {
  buildCreditCardCycleWindows,
  comparePeriods,
  PersistedStatementSnapshot,
  resolvePeriodForDate,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { resolveTodayIso } from '../../domain/credit-cards/credit-card-calculator';

export interface CreditCardStatementTouch {
  account: Pick<AccountEntity, 'id' | 'controlType'>;
  accountingDate: string;
  overridePeriod?: string | null;
}

/**
 * Automatically marks already-closed credit card statements (and any closed statements
 * chronologically after them) as `needsReview = true` when a manual ledger transaction
 * affecting a card's liability account is created, updated, or deleted.
 *
 * Short-circuits immediately with zero extra queries when no CREDIT_CARD account is involved.
 */
export async function markClosedCreditCardStatementsForReview(
  em: EntityManager,
  userId: string,
  touches: CreditCardStatementTouch[],
): Promise<void> {
  const cardTouches = touches.filter((t) => t.account?.controlType === 'CREDIT_CARD');
  if (cardTouches.length === 0) {
    return;
  }

  const byLiabilityAccount = new Map<string, CreditCardStatementTouch[]>();
  for (const touch of cardTouches) {
    const list = byLiabilityAccount.get(touch.account.id) || [];
    list.push(touch);
    byLiabilityAccount.set(touch.account.id, list);
  }

  const todayIso = resolveTodayIso();

  for (const [liabilityAccountId, accountTouches] of byLiabilityAccount.entries()) {
    const card = await em.findOne(CreditCardEntity, {
      where: { userId, liabilityAccountId },
      relations: ['statements'],
    });
    if (!card) continue;

    const statements = card.statements || [];
    const closedStatements = statements.filter((s) => s.closedAt !== null);
    if (closedStatements.length === 0) continue;

    const snapshots: PersistedStatementSnapshot[] = statements.map((st) => ({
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
    }));

    const earliestTouchDate = accountTouches.reduce<string>(
      (min, t) => (t.accountingDate < min ? t.accountingDate : min),
      String(card.openingDate),
    );
    const latestOverridePeriod = accountTouches.reduce<string | null>((max, t) => {
      if (!t.overridePeriod) return max;
      return !max || comparePeriods(t.overridePeriod, max) > 0 ? t.overridePeriod : max;
    }, null);

    const windows = buildCreditCardCycleWindows({
      openingDate: String(card.openingDate),
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      todayIso,
      persistedStatements: snapshots,
      earliestMovementDate: earliestTouchDate,
      latestRequiredPeriod: latestOverridePeriod,
    });

    let earliestAffectedPeriod: string | null = null;
    for (const touch of accountTouches) {
      const effectivePeriod =
        touch.overridePeriod || resolvePeriodForDate(touch.accountingDate, windows);
      if (!earliestAffectedPeriod || comparePeriods(effectivePeriod, earliestAffectedPeriod) < 0) {
        earliestAffectedPeriod = effectivePeriod;
      }
    }

    if (!earliestAffectedPeriod) continue;

    // A statement needs review if it is already closed AND its period >= earliestAffectedPeriod
    // (because balance adjustments/carry roll forward across closed statements).
    const toFlag = closedStatements.filter(
      (st) => !st.needsReview && comparePeriods(st.statementPeriod, earliestAffectedPeriod!) >= 0,
    );

    if (toFlag.length > 0) {
      for (const st of toFlag) {
        st.needsReview = true;
      }
      await em.save(CreditCardStatementEntity, toFlag);
    }
  }
}
