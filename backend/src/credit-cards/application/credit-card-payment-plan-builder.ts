import {
  addMonthsToPeriod,
  buildCreditCardCycleWindows,
  computeCreditCardPaymentPlan,
  computeCreditCardStatementChain,
  CreditCardPaymentPlanResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import type { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { extractLedgerMovementsForCard, resolveTodayIso } from '../domain/credit-card-calculator';
import { CreditCard } from '../domain/credit-card.model';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import {
  buildPersistedSnapshots,
  buildRawPlans,
  resolveCardRateToBase,
} from './credit-card-mapper';
import { CreditCardBudgetQueryPort } from './ports/credit-card-budget-query.port';

export interface BuildPaymentPlanOptions {
  monthsCount?: number;
  timezoneOffset?: number;
  referenceDate?: string; // YYYY-MM-DD override for deterministic Forecast / tests
  rateToBase?: number;
  userCurrencyService?: UserCurrencyService;
}

export async function buildCreditCardPaymentPlanForCard(
  creditCardRepository: CreditCardRepository,
  budgetQuery: CreditCardBudgetQueryPort,
  userId: string,
  cardOrId: string | CreditCard,
  options: BuildPaymentPlanOptions = {},
): Promise<CreditCardPaymentPlanResponse> {
  const card =
    typeof cardOrId === 'string' ? await creditCardRepository.findById(cardOrId, userId) : cardOrId;

  if (!card) {
    throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
  }

  const todayIso = options.referenceDate || resolveTodayIso(options.timezoneOffset);
  const monthsCount = Math.max(1, Math.min(24, Math.floor(options.monthsCount ?? 12)));
  const startMonth = todayIso.substring(0, 7);
  const decimalPlaces = card.currency?.decimalPlaces ?? 0;
  const rateToBase = await resolveCardRateToBase(card, userId, options);

  const transactions = await creditCardRepository.loadCardTransactions(
    userId,
    card.liabilityAccountId,
  );
  const transactionsById = new Map<string, (typeof transactions)[number]>();
  for (const tx of transactions) {
    transactionsById.set(tx.id, tx);
  }

  const cycleOverrides = await creditCardRepository.loadCycleOverridesForCard(card.id);
  const statements = card.statements || [];
  const plans = card.installmentPlans || [];

  const excludedLedgerIds = new Set<string>();
  const excludedNetPurchaseIds = new Set<string>();
  if (card.openingTransactionId) excludedNetPurchaseIds.add(card.openingTransactionId);

  for (const st of statements) {
    if (st.closingChargesTransactionId) {
      excludedLedgerIds.add(st.closingChargesTransactionId);
      excludedNetPurchaseIds.add(st.closingChargesTransactionId);
    }
    if (st.balanceAdjustmentTransactionId) {
      excludedLedgerIds.add(st.balanceAdjustmentTransactionId);
      excludedNetPurchaseIds.add(st.balanceAdjustmentTransactionId);
    }
  }
  for (const plan of plans) {
    excludedLedgerIds.add(plan.purchaseTransactionId);
    if (plan.isPreexisting) excludedNetPurchaseIds.add(plan.purchaseTransactionId);
    if (plan.decayFeeTransactionId) {
      excludedLedgerIds.add(plan.decayFeeTransactionId);
      excludedNetPurchaseIds.add(plan.decayFeeTransactionId);
    }
    if (plan.refundTransactionId) excludedLedgerIds.add(plan.refundTransactionId);
    for (const inst of plan.installments || []) {
      if (inst.interestTransactionId) {
        excludedLedgerIds.add(inst.interestTransactionId);
        excludedNetPurchaseIds.add(inst.interestTransactionId);
      }
    }
  }

  const ledgerMovements = extractLedgerMovementsForCard({
    liabilityAccountId: card.liabilityAccountId,
    openingTransactionId: card.openingTransactionId,
    excludedTransactionIds: excludedLedgerIds,
    transactions,
    decimalPlaces,
  });

  const earliestMovementDate = ledgerMovements.reduce<string | null>(
    (min, mv) => (!min || mv.date < min ? mv.date : min),
    null,
  );
  let latestRequiredPeriod: string | null = addMonthsToPeriod(startMonth, monthsCount + 1);
  for (const plan of plans) {
    for (const inst of plan.installments || []) {
      if (!latestRequiredPeriod || inst.targetStatementPeriod > latestRequiredPeriod) {
        latestRequiredPeriod = inst.targetStatementPeriod;
      }
    }
  }

  const persistedSnapshots = buildPersistedSnapshots(
    statements,
    transactionsById,
    card.liabilityAccountId,
    decimalPlaces,
  );

  const windows = buildCreditCardCycleWindows({
    openingDate: String(card.openingDate),
    defaultClosingDay: card.defaultClosingDay,
    defaultDueDay: card.defaultDueDay,
    todayIso,
    persistedStatements: persistedSnapshots,
    earliestMovementDate,
    latestRequiredPeriod,
  });

  const { rawPlans } = buildRawPlans(
    plans,
    transactionsById,
    card.liabilityAccountId,
    decimalPlaces,
  );

  const { cycles } = computeCreditCardStatementChain({
    windows,
    ledgerMovements,
    installmentPlans: rawPlans,
    cycleOverrides,
    todayIso,
    decimalPlaces,
  });

  const cashPayments = ledgerMovements
    .filter((mv) => mv.kind === 'PAYMENT')
    .map((mv) => ({
      date: mv.date,
      amount: roundCreditCardMoney(Math.abs(mv.amount), decimalPlaces),
    }));

  const calendarMonthNetPurchases: Record<string, number> = {};
  for (const tx of transactions) {
    if (excludedNetPurchaseIds.has(tx.id)) continue;
    if (tx.originModule === 'BALANCE_ADJUSTMENT') continue;
    const entries = tx.entries || [];
    const touchesCash = entries.some((e) => Boolean(e.account?.isCashOrBank));
    if (touchesCash) continue;

    let netCredit = 0;
    for (const e of entries) {
      if (e.accountId === card.liabilityAccountId) {
        netCredit += e.entryType === 'CREDIT' ? Number(e.amount || 0) : -Number(e.amount || 0);
      }
    }
    if (Math.abs(netCredit) > 0.0001) {
      const m = tx.accountingDate.substring(0, 7);
      calendarMonthNetPurchases[m] = roundCreditCardMoney(
        (calendarMonthNetPurchases[m] || 0) + netCredit,
        decimalPlaces,
      );
    }
  }

  const planRows = (await creditCardRepository.findPaymentPlanItems(card.id)) || [];

  const q2BudgetOutflowBaseByPeriod = await budgetQuery.loadQ2BudgetOutflowsByPeriod(
    userId,
    startMonth,
    monthsCount,
  );

  return computeCreditCardPaymentPlan({
    creditCardId: card.id,
    creditCardName: card.name,
    currencyCode: card.currency?.code || 'PYG',
    currencySymbol: card.currency?.symbol || '₲',
    decimalPlaces,
    rateToBase,
    creditLimit: card.creditLimit !== null ? Number(card.creditLimit) : null,
    defaultClosingDay: card.defaultClosingDay,
    defaultDueDay: card.defaultDueDay,
    todayIso,
    monthsCount,
    cycles,
    installmentPlans: rawPlans,
    cashPayments,
    calendarMonthNetPurchases,
    persistedPlanItems: planRows.map((p) => ({
      duePeriod: p.duePeriod,
      plannedUsage: roundCreditCardMoney(Number(p.plannedUsage || 0), decimalPlaces),
      plannedPayment:
        p.plannedPayment !== null && p.plannedPayment !== undefined
          ? roundCreditCardMoney(Number(p.plannedPayment), decimalPlaces)
          : null,
    })),
    q2BudgetOutflowBaseByPeriod,
  });
}
