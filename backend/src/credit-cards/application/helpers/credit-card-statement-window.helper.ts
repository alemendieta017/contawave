import {
  buildCreditCardCycleWindows,
  PersistedStatementSnapshot,
  resolvePeriodForDate,
} from '@sistema-contable/shared';
import { CreditCard, CreditCardStatement } from '../../domain/models/credit-card.model';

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
