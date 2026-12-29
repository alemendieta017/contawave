import {
  comparePeriods,
  computeCreditCardsPortfolioKpis,
  CreditCardDetailResponse,
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
  CreditCardsListResponse,
  RawCardInstallmentPlan,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import {
  ComputedCreditCardState,
  formatNullableIsoTimestamp,
  stripCycleMovements,
} from '../../domain/calculators/credit-card-statement-calculator';

export function mapInstallmentPlansToDto(params: {
  cardId: string;
  rawPlans: RawCardInstallmentPlan[];
  activeStatementPeriod: string;
  closedPeriods: Set<string>;
  decimalPlaces: number;
}): CreditCardInstallmentPlanDto[] {
  const { cardId, rawPlans, activeStatementPeriod, closedPeriods, decimalPlaces } = params;

  return rawPlans.map((raw) => {
    const scheduled = raw.installments.filter((i) => i.status === 'SCHEDULED');
    const billed = scheduled.filter(
      (i) => comparePeriods(i.targetStatementPeriod, activeStatementPeriod) <= 0,
    );
    const future = scheduled.filter(
      (i) => comparePeriods(i.targetStatementPeriod, activeStatementPeriod) > 0,
    );
    const nextInst = scheduled.find(
      (i) => comparePeriods(i.targetStatementPeriod, activeStatementPeriod) >= 0,
    );

    return {
      id: raw.id,
      creditCardId: cardId,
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
        (nextInst && nextInst.targetStatementPeriod === activeStatementPeriod ? 1 : 0),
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
        future.reduce((sum, i) => sum + i.principalAmount, 0),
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
}

export function mapCreditCardStateToDetailResponse(
  state: ComputedCreditCardState,
): CreditCardDetailResponse {
  const { card } = state;
  const activeSummary = stripCycleMovements(state.activeStatement);

  const cardDto: CreditCardListItemDto = {
    id: card.id,
    name: card.name,
    currencyId: card.currencyId,
    currencyCode: card.currency?.code || 'PYG',
    currencySymbol: card.currency?.symbol || '₲',
    decimalPlaces: state.decimalPlaces,
    rateToBase: state.rateToBase,
    liabilityAccountId: card.liabilityAccountId,
    liabilityAccountName: card.liabilityAccount?.name || card.name,
    defaultClosingDay: card.defaultClosingDay,
    defaultDueDay: card.defaultDueDay,
    creditLimit: state.creditLimit,
    openingDate: String(card.openingDate),
    openingTransactionId: card.openingTransactionId,
    openingBalanceRemaining: state.openingBalanceRemaining,
    status: card.status,
    activePeriod: state.activeStatement.period,
    activeStatement: activeSummary,
    nextPaymentDue: state.nextPaymentDue,
    pendingCloseCount: state.pendingCloseCycles.length,
    pendingClosePeriods: state.pendingCloseCycles.map((c) => c.period),
    needsReviewCount: state.needsReviewCount,
    totalDebt: state.totalDebt,
    totalDebtBase: state.totalDebtBase,
    availableCredit: state.availableCredit,
    availableCreditBase: state.availableCreditBase,
    utilizationPct: state.utilizationPct,
    futureInstallments: state.futureInstallments,
    futureInstallmentsBase: state.futureInstallmentsBase,
    activeInstallmentPlansCount: state.rawPlans.filter((p) => p.status === 'ACTIVE').length,
    canArchive: state.canArchive,
    archiveBlockReason: state.archiveBlockReason,
    canDelete: state.canDelete,
    deleteBlockReason: state.deleteBlockReason,
    createdAt: formatNullableIsoTimestamp(card.createdAt) ?? state.nowIso,
  };

  return {
    card: cardDto,
    cycles: state.cycles.map(stripCycleMovements),
    selectedCycle: state.selectedCycle,
    installmentPlans: mapInstallmentPlansToDto({
      cardId: card.id,
      rawPlans: state.rawPlans,
      activeStatementPeriod: state.activeStatement.period,
      closedPeriods: state.closedPeriods,
      decimalPlaces: state.decimalPlaces,
    }),
  };
}

export function mapCreditCardsListResponse(
  activeCards: CreditCardListItemDto[],
  archivedCards: CreditCardListItemDto[],
  todayIso: string,
): CreditCardsListResponse {
  return {
    kpis: computeCreditCardsPortfolioKpis(activeCards, archivedCards.length, todayIso),
    cards: activeCards,
    archivedCards,
  };
}
