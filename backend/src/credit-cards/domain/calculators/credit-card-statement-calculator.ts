import {
  buildCreditCardCycleWindows,
  comparePeriods,
  computeCreditCardNextPaymentDue,
  computeCreditCardStatementChain,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardNextPaymentDueDto,
  PersistedStatementSnapshot,
  RawCardInstallmentPlan,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { extractLedgerMovementsForCard } from './credit-card-calculator';
import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallmentPlan,
  CreditCardStatement,
} from '../models/credit-card.model';

type StatementChainResult = ReturnType<typeof computeCreditCardStatementChain>;
type ComputedCycle = StatementChainResult['cycles'][number];

export interface ComputedCreditCardState {
  card: CreditCard;
  decimalPlaces: number;
  rateToBase: number;
  nowIso: string;
  rawPlans: RawCardInstallmentPlan[];
  cycles: ComputedCycle[];
  activeStatement: ComputedCycle;
  selectedCycle: ComputedCycle;
  pendingCloseCycles: ComputedCycle[];
  needsReviewCount: number;
  creditLimit: number | null;
  totalDebt: number;
  totalDebtBase: number;
  futureInstallments: number;
  futureInstallmentsBase: number;
  availableCredit: number | null;
  availableCreditBase: number | null;
  utilizationPct: number | null;
  canArchive: boolean;
  archiveBlockReason: string | null;
  canDelete: boolean;
  deleteBlockReason: string | null;
  closedPeriods: Set<string>;
  nextPaymentDue: CreditCardNextPaymentDueDto | null;
  openingBalanceRemaining: number;
}

export function formatNullableIsoTimestamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : value;
}

function toTimestampMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : Date.parse(value);
}

function computeBalanceAdjustmentAmount(
  st: CreditCardStatement,
  transactionsById: Map<string, CardLedgerTransactionInput>,
  liabilityAccountId: string,
): number {
  if (!st.balanceAdjustmentTransactionId) return 0;
  const adjTx = transactionsById.get(st.balanceAdjustmentTransactionId);
  if (!adjTx) return 0;
  let total = 0;
  for (const e of adjTx.entries || []) {
    if (e.accountId === liabilityAccountId) {
      total += e.entryType === 'CREDIT' ? Number(e.amount || 0) : -Number(e.amount || 0);
    }
  }
  return total;
}

export function buildPersistedSnapshots(
  statements: CreditCardStatement[],
  transactionsById: Map<string, CardLedgerTransactionInput>,
  liabilityAccountId: string,
  decimalPlaces: number,
): PersistedStatementSnapshot[] {
  return statements.map((st) => {
    const balanceAdjustmentAmount = computeBalanceAdjustmentAmount(
      st,
      transactionsById,
      liabilityAccountId,
    );

    return {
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
      balanceAdjustmentAmount: roundCreditCardMoney(balanceAdjustmentAmount, decimalPlaces),
      closedAt: formatNullableIsoTimestamp(st.closedAt),
      closedByCatchup: Boolean(st.closedByCatchup),
      needsReview: Boolean(st.needsReview),
      lastClosedTotal: st.lastClosedTotal !== null ? Number(st.lastClosedTotal) : null,
    };
  });
}

function extractDecayFeeInfo(
  decayFeeTransactionId: string | null | undefined,
  transactionsById: Map<string, CardLedgerTransactionInput>,
  liabilityAccountId: string,
): {
  decayFeeAmount: number;
  decayFeeAccountId: string | null;
  decayFeeAccountName: string | null;
} {
  let decayFeeAmount = 0;
  let decayFeeAccountId: string | null = null;
  let decayFeeAccountName: string | null = null;
  if (!decayFeeTransactionId) {
    return { decayFeeAmount, decayFeeAccountId, decayFeeAccountName };
  }
  const feeTx = transactionsById.get(decayFeeTransactionId);
  if (!feeTx) {
    return { decayFeeAmount, decayFeeAccountId, decayFeeAccountName };
  }
  for (const e of feeTx.entries || []) {
    if (e.accountId === liabilityAccountId && e.entryType === 'CREDIT') {
      decayFeeAmount += Number(e.amount || 0);
    } else if (e.accountId !== liabilityAccountId) {
      decayFeeAccountId = e.accountId;
      decayFeeAccountName = e.account?.name || null;
    }
  }
  return { decayFeeAmount, decayFeeAccountId, decayFeeAccountName };
}

export function buildRawPlans(
  plans: CreditCardInstallmentPlan[],
  transactionsById: Map<string, CardLedgerTransactionInput>,
  liabilityAccountId: string,
  decimalPlaces: number,
  fallbackCreatedAtIso: string,
): RawCardInstallmentPlan[] {
  const rawPlans: RawCardInstallmentPlan[] = [];

  const sortedPlans = [...plans].sort((a, b) =>
    String(b.purchaseDate).localeCompare(String(a.purchaseDate)),
  );

  for (const plan of sortedPlans) {
    const sortedInst = [...(plan.installments || [])].sort(
      (a, b) => a.installmentNumber - b.installmentNumber,
    );

    const { decayFeeAmount, decayFeeAccountId, decayFeeAccountName } = extractDecayFeeInfo(
      plan.decayFeeTransactionId,
      transactionsById,
      liabilityAccountId,
    );

    rawPlans.push({
      id: plan.id,
      purchaseTransactionId: plan.purchaseTransactionId,
      description: plan.description,
      categoryAccountId: plan.categoryAccountId,
      categoryAccountName: plan.categoryAccountName || 'Categoría',
      interestExpenseAccountId: plan.interestExpenseAccountId || null,
      interestExpenseAccountName: plan.interestExpenseAccountName || null,
      purchaseDate: String(plan.purchaseDate),
      totalCapital: roundCreditCardMoney(Number(plan.totalCapital), decimalPlaces),
      startInstallmentNumber: plan.startInstallmentNumber,
      installmentsCount: plan.installmentsCount,
      withInterest: Boolean(plan.withInterest),
      isPreexisting: Boolean(plan.isPreexisting),
      status: plan.status,
      terminatedAtDate: plan.terminatedAtDate ? String(plan.terminatedAtDate) : null,
      terminatedStatementPeriod: plan.terminatedStatementPeriod || null,
      acceleratedCapitalAmount:
        plan.acceleratedCapitalAmount !== null ? Number(plan.acceleratedCapitalAmount) : null,
      refundedBilledCapital:
        plan.refundedBilledCapital !== null ? Number(plan.refundedBilledCapital) : null,
      decayFeeTransactionId: plan.decayFeeTransactionId || null,
      decayFeeAmount: roundCreditCardMoney(decayFeeAmount, decimalPlaces),
      decayFeeAccountId,
      decayFeeAccountName,
      refundTransactionId: plan.refundTransactionId || null,
      canUndoTermination:
        (plan.status === 'DECAYED' || plan.status === 'REFUNDED') &&
        Boolean(plan.terminationSnapshotJson),
      createdAt: formatNullableIsoTimestamp(plan.createdAt) ?? fallbackCreatedAtIso,
      installments: sortedInst.map((inst) => ({
        id: inst.id,
        installmentNumber: inst.installmentNumber,
        targetStatementPeriod: inst.targetStatementPeriod,
        principalAmount: roundCreditCardMoney(Number(inst.principalAmount), decimalPlaces),
        interestAmount: roundCreditCardMoney(Number(inst.interestAmount || 0), decimalPlaces),
        interestTransactionId: inst.interestTransactionId || null,
        absorbedByCatchup: Boolean(inst.absorbedByCatchup),
        status: inst.status,
      })),
    });
  }

  return rawPlans;
}

function hasStatementMetadata(statement: CreditCardStatement): boolean {
  if (!statement.closedAt) return true;
  if (statement.closingChargesTransactionId) return true;
  if (Array.isArray(statement.closingChargesJson) && statement.closingChargesJson.length > 0) {
    return true;
  }
  if (statement.balanceAdjustmentTransactionId) return true;
  if (statement.balanceAdjustmentMetaJson) return true;
  if (statement.minimumPayment !== null) return true;
  if (statement.closedByCatchup) return true;
  return Boolean(statement.needsReview);
}

export function isUntouchedOnboardingStatement(
  statement: CreditCardStatement,
  card: CreditCard,
  openingPeriod: string | undefined,
  plans: CreditCardInstallmentPlan[],
): boolean {
  if (hasStatementMetadata(statement)) return false;
  if (!openingPeriod || statement.statementPeriod !== openingPeriod) return false;

  const hasOnboardingOrigin =
    Boolean(card.openingTransactionId) || plans.some((p) => p.isPreexisting);
  if (!hasOnboardingOrigin) return false;

  if (statement.createdAt && statement.updatedAt) {
    const updatedDiff = Math.abs(
      toTimestampMs(statement.updatedAt) - toTimestampMs(statement.createdAt),
    );
    if (updatedDiff > 2_000) return false;
  }

  if (card.createdAt) {
    const closedDiff = Math.abs(toTimestampMs(statement.closedAt!) - toTimestampMs(card.createdAt));
    if (closedDiff > 10_000) return false;
  }

  return true;
}

export function computeOpeningBalanceRemaining(
  card: CreditCard,
  transactionsById: Map<string, CardLedgerTransactionInput>,
  decimalPlaces: number,
): number {
  if (!card.openingTransactionId) return 0;
  const openingTx = transactionsById.get(card.openingTransactionId);
  if (!openingTx) return 0;
  let netCredit = 0;
  for (const e of openingTx.entries || []) {
    if (e.accountId === card.liabilityAccountId) {
      netCredit += e.entryType === 'CREDIT' ? Number(e.amount || 0) : -Number(e.amount || 0);
    }
  }
  return roundCreditCardMoney(Math.max(0, netCredit), decimalPlaces);
}

export function computeCardCycleChain(params: {
  card: CreditCard;
  statements: CreditCardStatement[];
  plans: CreditCardInstallmentPlan[];
  transactionsById: Map<string, CardLedgerTransactionInput>;
  ledgerMovements: ReturnType<typeof extractLedgerMovementsForCard>;
  cycleOverrides: Map<string, string>;
  todayIso: string;
  decimalPlaces: number;
  earliestMovementDate: string | null;
  latestRequiredPeriod: string | null;
  nowIso: string;
}) {
  const persistedSnapshots = buildPersistedSnapshots(
    params.statements,
    params.transactionsById,
    params.card.liabilityAccountId,
    params.decimalPlaces,
  );

  const windows = buildCreditCardCycleWindows({
    openingDate: String(params.card.openingDate),
    defaultClosingDay: params.card.defaultClosingDay,
    defaultDueDay: params.card.defaultDueDay,
    todayIso: params.todayIso,
    persistedStatements: persistedSnapshots,
    earliestMovementDate: params.earliestMovementDate,
    latestRequiredPeriod: params.latestRequiredPeriod,
  });

  const rawPlans = buildRawPlans(
    params.plans,
    params.transactionsById,
    params.card.liabilityAccountId,
    params.decimalPlaces,
    params.nowIso,
  );

  const { cycles, cycleMap } = computeCreditCardStatementChain({
    windows,
    ledgerMovements: params.ledgerMovements,
    installmentPlans: rawPlans,
    cycleOverrides: params.cycleOverrides,
    todayIso: params.todayIso,
    decimalPlaces: params.decimalPlaces,
  });

  return { rawPlans, windows, cycles, cycleMap };
}

export function stripCycleMovements(cycle: ComputedCycle): Omit<ComputedCycle, 'movements'> {
  const summary: Partial<ComputedCycle> = { ...cycle };
  delete summary.movements;
  return summary as Omit<ComputedCycle, 'movements'>;
}

export function collectExcludedTransactionIds(
  statements: CreditCardStatement[],
  plans: CreditCardInstallmentPlan[],
): Set<string> {
  const excludedTransactionIds = new Set<string>();
  for (const st of statements) {
    if (st.closingChargesTransactionId) excludedTransactionIds.add(st.closingChargesTransactionId);
    if (st.balanceAdjustmentTransactionId) {
      excludedTransactionIds.add(st.balanceAdjustmentTransactionId);
    }
  }
  for (const plan of plans) {
    excludedTransactionIds.add(plan.purchaseTransactionId);
    if (plan.decayFeeTransactionId) excludedTransactionIds.add(plan.decayFeeTransactionId);
    if (plan.refundTransactionId) excludedTransactionIds.add(plan.refundTransactionId);
    for (const inst of plan.installments || []) {
      if (inst.interestTransactionId) excludedTransactionIds.add(inst.interestTransactionId);
    }
  }
  return excludedTransactionIds;
}

export function resolveLatestRequiredPeriod(
  requestedPeriod: string | undefined,
  plans: CreditCardInstallmentPlan[],
  cycleOverridesMap?: Map<string, string>,
): string | null {
  let latestRequiredPeriod: string | null = requestedPeriod || null;
  for (const plan of plans) {
    for (const inst of plan.installments || []) {
      if (
        !latestRequiredPeriod ||
        comparePeriods(inst.targetStatementPeriod, latestRequiredPeriod) > 0
      ) {
        latestRequiredPeriod = inst.targetStatementPeriod;
      }
    }
  }
  if (cycleOverridesMap) {
    for (const overridePeriod of cycleOverridesMap.values()) {
      if (!latestRequiredPeriod || comparePeriods(overridePeriod, latestRequiredPeriod) > 0) {
        latestRequiredPeriod = overridePeriod;
      }
    }
  }
  return latestRequiredPeriod;
}

function resolveArchiveState(
  totalDebt: number,
  rawPlans: RawCardInstallmentPlan[],
  currentPeriod: string,
): { canArchive: boolean; archiveBlockReason: string | null } {
  const futureScheduledCount = rawPlans.reduce(
    (count, plan) =>
      count +
      plan.installments.filter(
        (i) =>
          i.status === 'SCHEDULED' && comparePeriods(i.targetStatementPeriod, currentPeriod) > 0,
      ).length,
    0,
  );
  if (Math.abs(totalDebt) >= CREDIT_CARD_BALANCE_TOLERANCE) {
    return {
      canArchive: false,
      archiveBlockReason: 'La tarjeta debe tener deuda total en 0 antes de archivarse.',
    };
  }
  if (futureScheduledCount > 0) {
    return {
      canArchive: false,
      archiveBlockReason: 'La tarjeta tiene cuotas futuras programadas.',
    };
  }
  return { canArchive: true, archiveBlockReason: null };
}

function resolveDeleteState(params: {
  card: CreditCard;
  statements: CreditCardStatement[];
  plans: CreditCardInstallmentPlan[];
  transactions: CardLedgerTransactionInput[];
  openingPeriod: string | undefined;
}): { canDelete: boolean; deleteBlockReason: string | null } {
  const { card, statements, plans, transactions, openingPeriod } = params;
  const hasClosedStatements = statements.some(
    (s) => s.closedAt !== null && !isUntouchedOnboardingStatement(s, card, openingPeriod, plans),
  );
  const nonPreexistingPlans = plans.some((p) => !p.isPreexisting);
  const postedPlanInterests = plans.some((p) =>
    (p.installments || []).some((i) => Boolean(i.interestTransactionId)),
  );
  const allowedTxIds = new Set<string>();
  if (card.openingTransactionId) allowedTxIds.add(card.openingTransactionId);
  for (const p of plans) {
    if (p.isPreexisting) allowedTxIds.add(p.purchaseTransactionId);
  }
  const hasAdditionalMovements = transactions.some((t) => !allowedTxIds.has(t.id));

  const canDelete =
    !hasClosedStatements && !nonPreexistingPlans && !postedPlanInterests && !hasAdditionalMovements;
  return {
    canDelete,
    deleteBlockReason: canDelete
      ? null
      : 'No se puede eliminar una tarjeta con movimientos o extractos cerrados. Puedes archivarla cuando su saldo sea 0.',
  };
}

export function computeCreditCardState(params: {
  card: CreditCard;
  transactions: CardLedgerTransactionInput[];
  cycleOverridesMap: Map<string, string>;
  todayIso: string;
  rateToBase: number;
  nowIso: string;
  requestedPeriod?: string;
}): ComputedCreditCardState {
  const { card, transactions, cycleOverridesMap, todayIso, rateToBase, nowIso, requestedPeriod } =
    params;
  const decimalPlaces = card.currency?.decimalPlaces ?? 0;
  const transactionsById = new Map(transactions.map((tx) => [tx.id, tx]));
  const statements = card.statements || [];
  const plans = card.installmentPlans || [];
  const excludedTransactionIds = collectExcludedTransactionIds(statements, plans);

  const ledgerMovements = extractLedgerMovementsForCard({
    liabilityAccountId: card.liabilityAccountId,
    openingTransactionId: card.openingTransactionId,
    excludedTransactionIds,
    transactions,
    decimalPlaces,
  });

  const earliestMovementDate = ledgerMovements.reduce<string | null>(
    (min, mv) => (!min || mv.date < min ? mv.date : min),
    null,
  );
  const latestRequiredPeriod = resolveLatestRequiredPeriod(
    requestedPeriod,
    plans,
    cycleOverridesMap,
  );

  const { rawPlans, windows, cycles, cycleMap } = computeCardCycleChain({
    card,
    statements,
    plans,
    transactionsById,
    ledgerMovements,
    cycleOverrides: cycleOverridesMap,
    todayIso,
    decimalPlaces,
    earliestMovementDate,
    latestRequiredPeriod,
    nowIso,
  });

  const pendingOrReview = cycles.filter(
    (c) => c.derivedStatus === 'PENDING_CLOSE' || c.derivedStatus === 'NEEDS_REVIEW',
  );
  const openCycles = cycles.filter((c) => c.derivedStatus === 'OPEN');
  const currentOpenCycle = openCycles[0] || cycles[cycles.length - 1];
  const activeStatement =
    pendingOrReview.length > 0 ? pendingOrReview[pendingOrReview.length - 1] : currentOpenCycle;
  const selectedCycle = (requestedPeriod && cycleMap.get(requestedPeriod)) || activeStatement;

  const pendingCloseCycles = cycles.filter((c) => c.derivedStatus === 'PENDING_CLOSE');
  const needsReviewCount = cycles.filter((c) => c.derivedStatus === 'NEEDS_REVIEW').length;

  const creditLimit = card.creditLimit !== null ? Number(card.creditLimit) : null;
  const debtSource = currentOpenCycle ?? activeStatement;
  const totalDebt = debtSource.totalDebt;
  const totalDebtBase = roundCreditCardMoney(totalDebt * rateToBase, 4);
  const futureInstallments = debtSource.futureInstallments;
  const futureInstallmentsBase = roundCreditCardMoney(futureInstallments * rateToBase, 4);

  const availableCredit =
    creditLimit !== null
      ? roundCreditCardMoney(Math.max(0, creditLimit - Math.max(0, totalDebt)), decimalPlaces)
      : null;
  const availableCreditBase =
    availableCredit !== null ? roundCreditCardMoney(availableCredit * rateToBase, 4) : null;
  const utilizationPct =
    creditLimit !== null && creditLimit > 0
      ? Math.round((Math.max(0, totalDebt) / creditLimit) * 1000) / 10
      : null;

  const { canArchive, archiveBlockReason } = resolveArchiveState(
    totalDebt,
    rawPlans,
    currentOpenCycle.period,
  );
  const openingPeriod =
    (card.openingTransactionId && cycleOverridesMap.get(card.openingTransactionId)) ||
    windows[0]?.period;
  const { canDelete, deleteBlockReason } = resolveDeleteState({
    card,
    statements,
    plans,
    transactions,
    openingPeriod,
  });

  const closedPeriods = new Set(
    statements.filter((s) => s.closedAt !== null).map((s) => s.statementPeriod),
  );
  const nextPaymentDue = computeCreditCardNextPaymentDue({
    cycles,
    todayIso,
    decimalPlaces,
    rateToBase,
  });
  const openingBalanceRemaining = computeOpeningBalanceRemaining(
    card,
    transactionsById,
    decimalPlaces,
  );

  return {
    card,
    decimalPlaces,
    rateToBase,
    nowIso,
    rawPlans,
    cycles,
    activeStatement,
    selectedCycle,
    pendingCloseCycles,
    needsReviewCount,
    creditLimit,
    totalDebt,
    totalDebtBase,
    futureInstallments,
    futureInstallmentsBase,
    availableCredit,
    availableCreditBase,
    utilizationPct,
    canArchive,
    archiveBlockReason,
    canDelete,
    deleteBlockReason,
    closedPeriods,
    nextPaymentDue,
    openingBalanceRemaining,
  };
}
