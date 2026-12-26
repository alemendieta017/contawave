import {
  buildCreditCardCycleWindows,
  comparePeriods,
  resolvePeriodForDate,
} from '@sistema-contable/shared';
import { Account } from '../domain/ledger.model';
import { CreditCardReviewPort } from './ports/credit-card-review.port';

export interface CreditCardStatementTouch {
  account: Pick<Account, 'id' | 'controlType'>;
  accountingDate: string;
  overridePeriod?: string | null;
}

function resolveTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Automatically marks already-closed credit card statements (and any closed statements
 * chronologically after them) as `needsReview = true` when a manual ledger transaction
 * affecting a card's liability account is created, updated, or deleted.
 *
 * Short-circuits immediately with zero extra queries when no CREDIT_CARD account is involved.
 */
export async function markClosedCreditCardStatementsForReview(
  creditCardReviewPort: CreditCardReviewPort,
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

  const liabilityAccountIds = Array.from(byLiabilityAccount.keys());
  const cards = await creditCardReviewPort.findCardsWithStatementsByLiabilityAccounts(
    userId,
    liabilityAccountIds,
  );
  if (cards.length === 0) {
    return;
  }

  const todayIso = resolveTodayIso();
  const statementIdsToFlag: string[] = [];

  for (const card of cards) {
    const accountTouches = byLiabilityAccount.get(card.liabilityAccountId);
    if (!accountTouches || accountTouches.length === 0) continue;

    const statements = card.statements || [];
    const closedStatements = statements.filter((s) => s.closedAt !== null);
    if (closedStatements.length === 0) continue;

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
      persistedStatements: statements,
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

    for (const st of toFlag) {
      statementIdsToFlag.push(st.id);
    }
  }

  if (statementIdsToFlag.length > 0) {
    await creditCardReviewPort.flagStatementsForReview(statementIdsToFlag);
  }
}
