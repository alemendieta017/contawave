import {
  buildCreditCardCycleWindows,
  comparePeriods,
  computeCreditCardNextPaymentDue,
  computeCreditCardStatementChain,
  computeCreditCardsPortfolioKpis,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardDetailResponse,
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
  CreditCardsListResponse,
  PersistedStatementSnapshot,
  RawCardInstallmentPlan,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import type { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { extractLedgerMovementsForCard, resolveTodayIso } from '../domain/credit-card-calculator';
import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallmentPlan,
  CreditCardStatement,
} from '../domain/credit-card.model';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';

export interface CreditCardLoadOptions {
  requestedPeriod?: string;
  timezoneOffset?: number;
  cycleOverridesMap?: Map<string, string>;
  rateToBase?: number;
  userCurrencyService?: UserCurrencyService;
}

export async function resolveCardRateToBase(
  card: { currencyId: string; currency?: { rateToBase?: number | string | null } | null },
  userId: string,
  options?: { rateToBase?: number; userCurrencyService?: UserCurrencyService },
): Promise<number> {
  if (options?.rateToBase !== undefined && options.rateToBase > 0) {
    return options.rateToBase;
  }
  if (options?.userCurrencyService) {
    return options.userCurrencyService.getRateToBase(userId, card.currencyId);
  }
  const fallback = Number(card.currency?.rateToBase || 1);
  return fallback > 0 ? fallback : 1;
}

export function buildPersistedSnapshots(
  statements: CreditCardStatement[],
  transactionsById: Map<string, CardLedgerTransactionInput>,
  liabilityAccountId: string,
  decimalPlaces: number,
): PersistedStatementSnapshot[] {
  return statements.map((st) => {
    let balanceAdjustmentAmount = 0;
    if (st.balanceAdjustmentTransactionId) {
      const adjTx = transactionsById.get(st.balanceAdjustmentTransactionId);
      if (adjTx) {
        for (const e of adjTx.entries || []) {
          if (e.accountId === liabilityAccountId) {
            balanceAdjustmentAmount +=
              e.entryType === 'CREDIT' ? Number(e.amount || 0) : -Number(e.amount || 0);
          }
        }
      }
    }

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
      closedAt: st.closedAt ? new Date(st.closedAt).toISOString() : null,
      closedByCatchup: Boolean(st.closedByCatchup),
      needsReview: Boolean(st.needsReview),
      lastClosedTotal: st.lastClosedTotal !== null ? Number(st.lastClosedTotal) : null,
    };
  });
}

export function buildRawPlans(
  plans: CreditCardInstallmentPlan[],
  transactionsById: Map<string, CardLedgerTransactionInput>,
  liabilityAccountId: string,
  decimalPlaces: number,
): { rawPlans: RawCardInstallmentPlan[]; dtoPlans: CreditCardInstallmentPlanDto[] } {
  const rawPlans: RawCardInstallmentPlan[] = [];
  const dtoPlans: CreditCardInstallmentPlanDto[] = [];

  const sortedPlans = [...plans].sort((a, b) =>
    String(b.purchaseDate).localeCompare(String(a.purchaseDate)),
  );

  for (const plan of sortedPlans) {
    const sortedInst = [...(plan.installments || [])].sort(
      (a, b) => a.installmentNumber - b.installmentNumber,
    );

    let decayFeeAmount = 0;
    let decayFeeAccountId: string | null = null;
    let decayFeeAccountName: string | null = null;
    if (plan.decayFeeTransactionId) {
      const feeTx = transactionsById.get(plan.decayFeeTransactionId);
      if (feeTx) {
        for (const e of feeTx.entries || []) {
          if (e.accountId === liabilityAccountId && e.entryType === 'CREDIT') {
            decayFeeAmount += Number(e.amount || 0);
          } else if (e.accountId !== liabilityAccountId) {
            decayFeeAccountId = e.accountId;
            decayFeeAccountName = e.account?.name || null;
          }
        }
      }
    }

    const raw: RawCardInstallmentPlan = {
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
      createdAt: plan.createdAt ? new Date(plan.createdAt).toISOString() : new Date().toISOString(),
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
    };
    rawPlans.push(raw);
  }

  return { rawPlans, dtoPlans };
}

export function isUntouchedOnboardingStatement(
  statement: CreditCardStatement,
  card: CreditCard,
  openingPeriod: string | undefined,
  plans: CreditCardInstallmentPlan[],
): boolean {
  if (!statement.closedAt) return false;
  if (statement.closingChargesTransactionId) return false;
  if (Array.isArray(statement.closingChargesJson) && statement.closingChargesJson.length > 0) {
    return false;
  }
  if (statement.balanceAdjustmentTransactionId) return false;
  if (statement.balanceAdjustmentMetaJson) return false;
  if (statement.minimumPayment !== null) return false;
  if (statement.closedByCatchup) return false;
  if (statement.needsReview) return false;
  if (!openingPeriod || statement.statementPeriod !== openingPeriod) return false;

  const hasOnboardingOrigin =
    Boolean(card.openingTransactionId) || plans.some((p) => p.isPreexisting);
  if (!hasOnboardingOrigin) return false;

  if (statement.createdAt && statement.updatedAt) {
    const updatedDiff = Math.abs(
      new Date(statement.updatedAt).getTime() - new Date(statement.createdAt).getTime(),
    );
    if (updatedDiff > 2_000) return false;
  }

  if (card.createdAt) {
    const closedDiff = Math.abs(
      new Date(statement.closedAt).getTime() - new Date(card.createdAt).getTime(),
    );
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

export async function buildCreditCardDetailFromCard(
  creditCardRepository: CreditCardRepository,
  userId: string,
  card: CreditCard,
  options: CreditCardLoadOptions = {},
): Promise<CreditCardDetailResponse> {
  const todayIso = resolveTodayIso(options.timezoneOffset);
  const decimalPlaces = card.currency?.decimalPlaces ?? 0;
  const rateToBase = await resolveCardRateToBase(card, userId, options);

  const transactions = await creditCardRepository.loadCardTransactions(
    userId,
    card.liabilityAccountId,
  );
  const transactionsById = new Map<string, CardLedgerTransactionInput>();
  for (const tx of transactions) {
    transactionsById.set(tx.id, tx);
  }

  const cycleOverridesMap =
    options.cycleOverridesMap ?? (await creditCardRepository.loadCycleOverridesForCard(card.id));

  const statements = card.statements || [];
  const plans = card.installmentPlans || [];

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

  let latestRequiredPeriod: string | null = options.requestedPeriod || null;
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
  for (const overridePeriod of cycleOverridesMap.values()) {
    if (!latestRequiredPeriod || comparePeriods(overridePeriod, latestRequiredPeriod) > 0) {
      latestRequiredPeriod = overridePeriod;
    }
  }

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
  });

  const pendingOrReview = cycles.filter(
    (c) => c.derivedStatus === 'PENDING_CLOSE' || c.derivedStatus === 'NEEDS_REVIEW',
  );
  const openCycles = cycles.filter((c) => c.derivedStatus === 'OPEN');
  const currentOpenCycle = openCycles[0] || cycles[cycles.length - 1];
  const activeStatement =
    pendingOrReview.length > 0 ? pendingOrReview[pendingOrReview.length - 1] : currentOpenCycle;

  const selectedCycle =
    (options.requestedPeriod && cycleMap.get(options.requestedPeriod)) || activeStatement;

  const pendingCloseCycles = cycles.filter((c) => c.derivedStatus === 'PENDING_CLOSE');
  const needsReviewCount = cycles.filter((c) => c.derivedStatus === 'NEEDS_REVIEW').length;

  const creditLimit = card.creditLimit !== null ? Number(card.creditLimit) : null;
  const totalDebt = currentOpenCycle ? currentOpenCycle.totalDebt : activeStatement.totalDebt;
  const totalDebtBase = roundCreditCardMoney(totalDebt * rateToBase, 4);

  const futureInstallments = currentOpenCycle
    ? currentOpenCycle.futureInstallments
    : activeStatement.futureInstallments;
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

  const futureScheduledCount = rawPlans.reduce(
    (count, plan) =>
      count +
      plan.installments.filter(
        (i) =>
          i.status === 'SCHEDULED' &&
          comparePeriods(i.targetStatementPeriod, currentOpenCycle.period) > 0,
      ).length,
    0,
  );

  const canArchive =
    Math.abs(totalDebt) < CREDIT_CARD_BALANCE_TOLERANCE && futureScheduledCount === 0;
  const archiveBlockReason = canArchive
    ? null
    : Math.abs(totalDebt) >= CREDIT_CARD_BALANCE_TOLERANCE
      ? 'La tarjeta debe tener deuda total en 0 antes de archivarse.'
      : 'La tarjeta tiene cuotas futuras programadas.';

  const openingPeriod =
    (card.openingTransactionId && cycleOverridesMap.get(card.openingTransactionId)) ||
    windows[0]?.period;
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
  const deleteBlockReason = canDelete
    ? null
    : 'No se puede eliminar una tarjeta con movimientos o extractos cerrados. Puedes archivarla cuando su saldo sea 0.';

  const closedPeriods = new Set(
    statements.filter((s) => s.closedAt !== null).map((s) => s.statementPeriod),
  );

  const installmentPlansDto: CreditCardInstallmentPlanDto[] = rawPlans.map((raw) => {
    const scheduled = raw.installments.filter((i) => i.status === 'SCHEDULED');
    const billed = scheduled.filter(
      (i) => comparePeriods(i.targetStatementPeriod, activeStatement.period) <= 0,
    );
    const future = scheduled.filter(
      (i) => comparePeriods(i.targetStatementPeriod, activeStatement.period) > 0,
    );
    const nextInst = scheduled.find(
      (i) => comparePeriods(i.targetStatementPeriod, activeStatement.period) >= 0,
    );
    return {
      id: raw.id,
      creditCardId: card.id,
      purchaseTransactionId: raw.purchaseTransactionId,
      description: raw.description,
      categoryAccountId: raw.categoryAccountId,
      categoryAccountName: raw.categoryAccountName,
      interestExpenseAccountId: raw.interestExpenseAccountId,
      interestExpenseAccountName: raw.interestExpenseAccountName,
      purchaseDate: raw.purchaseDate,
      totalCapital: raw.totalCapital,
      startInstallmentNumber: raw.startInstallmentNumber,
      installmentsCount: raw.installmentsCount,
      remainingInstallmentsCount:
        future.length +
        (nextInst && nextInst.targetStatementPeriod === activeStatement.period ? 1 : 0),
      billedInstallmentsCount: billed.length,
      withInterest: raw.withInterest,
      isPreexisting: raw.isPreexisting,
      status: raw.status,
      terminatedAtDate: raw.terminatedAtDate,
      terminatedStatementPeriod: raw.terminatedStatementPeriod,
      acceleratedCapitalAmount: raw.acceleratedCapitalAmount,
      refundedBilledCapital: raw.refundedBilledCapital,
      decayFeeTransactionId: raw.decayFeeTransactionId,
      refundTransactionId: raw.refundTransactionId,
      canUndoTermination: raw.canUndoTermination,
      nextInstallmentPeriod: nextInst?.targetStatementPeriod || null,
      nextInstallmentNumber: nextInst?.installmentNumber || null,
      futureCapital: roundCreditCardMoney(
        future.reduce((s, i) => s + i.principalAmount, 0),
        decimalPlaces,
      ),
      installments: raw.installments.map((i) => ({
        ...i,
        planId: raw.id,
        isLocked:
          i.status !== 'SCHEDULED' ||
          Boolean(i.interestTransactionId) ||
          closedPeriods.has(i.targetStatementPeriod),
      })),
      createdAt: raw.createdAt,
    };
  });

  const activeSummary = (({ movements: _m, ...rest }) => rest)(activeStatement);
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

  const cardDto: CreditCardListItemDto = {
    id: card.id,
    name: card.name,
    currencyId: card.currencyId,
    currencyCode: card.currency?.code || 'PYG',
    currencySymbol: card.currency?.symbol || '₲',
    decimalPlaces,
    rateToBase,
    liabilityAccountId: card.liabilityAccountId,
    liabilityAccountName: card.liabilityAccount?.name || card.name,
    defaultClosingDay: card.defaultClosingDay,
    defaultDueDay: card.defaultDueDay,
    creditLimit,
    openingDate: String(card.openingDate),
    openingTransactionId: card.openingTransactionId,
    openingBalanceRemaining,
    status: card.status,
    activePeriod: activeStatement.period,
    activeStatement: activeSummary,
    nextPaymentDue,
    pendingCloseCount: pendingCloseCycles.length,
    pendingClosePeriods: pendingCloseCycles.map((c) => c.period),
    needsReviewCount,
    totalDebt,
    totalDebtBase,
    availableCredit,
    availableCreditBase,
    utilizationPct,
    futureInstallments,
    futureInstallmentsBase,
    activeInstallmentPlansCount: rawPlans.filter((p) => p.status === 'ACTIVE').length,
    canArchive,
    archiveBlockReason,
    canDelete,
    deleteBlockReason,
    createdAt: card.createdAt ? new Date(card.createdAt).toISOString() : new Date().toISOString(),
  };

  return {
    card: cardDto,
    cycles: cycles.map(({ movements: _m, ...summary }) => summary),
    selectedCycle,
    installmentPlans: installmentPlansDto,
  };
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

  const { rawPlans, dtoPlans } = buildRawPlans(
    params.plans,
    params.transactionsById,
    params.card.liabilityAccountId,
    params.decimalPlaces,
  );

  const { cycles, cycleMap } = computeCreditCardStatementChain({
    windows,
    ledgerMovements: params.ledgerMovements,
    installmentPlans: rawPlans,
    cycleOverrides: params.cycleOverrides,
    todayIso: params.todayIso,
    decimalPlaces: params.decimalPlaces,
  });

  return { rawPlans, dtoPlans, windows, cycles, cycleMap };
}

export async function buildCreditCardDetail(
  creditCardRepository: CreditCardRepository,
  userId: string,
  cardId: string,
  options: CreditCardLoadOptions = {},
): Promise<CreditCardDetailResponse> {
  const card = await creditCardRepository.findById(cardId, userId);

  if (!card) {
    throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
  }

  return buildCreditCardDetailFromCard(creditCardRepository, userId, card, options);
}

export async function buildCreditCardsList(
  creditCardRepository: CreditCardRepository,
  userId: string,
  timezoneOffsetOrOptions?:
    | number
    | { timezoneOffset?: number; userCurrencyService?: UserCurrencyService },
): Promise<CreditCardsListResponse> {
  const timezoneOffset =
    typeof timezoneOffsetOrOptions === 'number'
      ? timezoneOffsetOrOptions
      : timezoneOffsetOrOptions?.timezoneOffset;
  const userCurrencyService =
    typeof timezoneOffsetOrOptions === 'object'
      ? timezoneOffsetOrOptions?.userCurrencyService
      : undefined;

  const todayIso = resolveTodayIso(timezoneOffset);
  const allCards = (await creditCardRepository.findByUser(userId)) || [];

  const rateMap =
    userCurrencyService && allCards.length > 0
      ? await userCurrencyService.getRateMapForUser(userId)
      : undefined;

  const activeItems: CreditCardListItemDto[] = [];
  const archivedItems: CreditCardListItemDto[] = [];

  for (const card of allCards) {
    const detail = await buildCreditCardDetailFromCard(creditCardRepository, userId, card, {
      timezoneOffset,
      rateToBase: rateMap?.get(card.currencyId),
      userCurrencyService,
    });
    if (detail.card.status === 'ACTIVE') {
      activeItems.push(detail.card);
    } else {
      archivedItems.push(detail.card);
    }
  }

  const kpis = computeCreditCardsPortfolioKpis(activeItems, archivedItems.length, todayIso);

  return {
    kpis,
    cards: activeItems,
    archivedCards: archivedItems,
  };
}
