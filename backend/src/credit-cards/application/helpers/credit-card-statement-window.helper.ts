import {
  buildCreditCardCycleWindows,
  PersistedStatementSnapshot,
  resolvePeriodForDate,
} from '@sistema-contable/shared';
import { CreditCard, CreditCardStatement } from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';

export function buildCardPersistedSnapshots(
  statements: CreditCardStatement[],
): PersistedStatementSnapshot[] {
  return statements.map((st) => ({
    id: st.id,
    statementPeriod: st.statementPeriod,
    closingDate: String(st.closingDate),
    dueDate: String(st.dueDate),
    nextClosingDate: st.nextClosingDate ? String(st.nextClosingDate) : null,
    nextDueDate: st.nextDueDate ? String(st.nextDueDate) : null,
    minimumPayment: st.minimumPayment !== null ? Number(st.minimumPayment) : null,
    closingCharges: Array.isArray(st.closingChargesJson) ? st.closingChargesJson : [],
    closingChargesTransactionId: st.closingChargesTransactionId || null,
    balanceAdjustmentMeta: st.balanceAdjustmentMetaJson || null,
    balanceAdjustmentTransactionId: st.balanceAdjustmentTransactionId || null,
    balanceAdjustmentAmount: 0,
    closedAt: st.closedAt ? new Date(st.closedAt).toISOString() : null,
    closedByCatchup: Boolean(st.closedByCatchup),
    needsReview: Boolean(st.needsReview),
    lastClosedTotal: st.lastClosedTotal !== null ? Number(st.lastClosedTotal) : null,
  }));
}

export function resolvePeriodForCardDate(
  card: CreditCard,
  dateIso: string,
  todayIso: string,
): string {
  const persistedSnapshots = buildCardPersistedSnapshots(card.statements || []);
  const windows = buildCreditCardCycleWindows({
    openingDate: String(card.openingDate),
    defaultClosingDay: card.defaultClosingDay,
    defaultDueDay: card.defaultDueDay,
    todayIso,
    persistedStatements: persistedSnapshots,
    earliestMovementDate: dateIso,
  });
  return resolvePeriodForDate(dateIso, windows);
}

export async function markClosedStatementForReviewOnDate(
  creditCardRepository: CreditCardRepository,
  card: CreditCard,
  dateIso: string,
  todayIso: string,
): Promise<string> {
  const targetPeriod = resolvePeriodForCardDate(card, dateIso, todayIso);
  const affectedSt = (card.statements || []).find((s) => s.statementPeriod === targetPeriod);
  if (affectedSt && affectedSt.closedAt !== null && !affectedSt.needsReview) {
    affectedSt.needsReview = true;
    await creditCardRepository.saveStatement(affectedSt);
  }
  return targetPeriod;
}
