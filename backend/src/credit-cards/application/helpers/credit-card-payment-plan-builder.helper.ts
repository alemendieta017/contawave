import {
  addMonthsToPeriod,
  computeCreditCardPaymentPlan,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardPaymentPlanResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import type { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import {
  extractLedgerMovementsForCard,
  resolveTodayIso,
} from '../../domain/calculators/credit-card-calculator';
import { CreditCard } from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import {
  collectExcludedTransactionIds,
  collectPostedInterestTransactionIds,
  computeCardCycleChain,
  resolveLatestRequiredPeriod,
} from '../../domain/calculators/credit-card-statement-calculator';
import { resolveCardRateToBase } from '../services/credit-card-read.service';
import { CreditCardBudgetQueryPort } from '../ports/credit-card-budget-query.port';

export interface BuildPaymentPlanOptions {
  monthsCount?: number;
  timezoneOffset?: number;
  referenceDate?: string; // YYYY-MM-DD override for deterministic Forecast / tests
  rateToBase?: number;
  userCurrencyService?: UserCurrencyService;
}

import { collectInstallmentPostedTxIds } from './credit-card-installment.helper';

function addIfPresent(set: Set<string>, id: string | null | undefined): void {
  if (id) set.add(id);
}

function collectExcludedNetPurchaseIds(
  card: CreditCard,
  statements: NonNullable<CreditCard['statements']>,
  plans: NonNullable<CreditCard['installmentPlans']>,
): Set<string> {
  const excludedNetPurchaseIds = new Set<string>();
  addIfPresent(excludedNetPurchaseIds, card.openingTransactionId);

  for (const st of statements) {
    addIfPresent(excludedNetPurchaseIds, st.closingChargesTransactionId);
    addIfPresent(excludedNetPurchaseIds, st.balanceAdjustmentTransactionId);
  }
  for (const plan of plans) {
    if (plan.isPreexisting) excludedNetPurchaseIds.add(plan.purchaseTransactionId);
    addIfPresent(excludedNetPurchaseIds, plan.decayFeeTransactionId);
    for (const inst of plan.installments || []) {
      for (const txId of collectInstallmentPostedTxIds(inst)) {
        excludedNetPurchaseIds.add(txId);
      }
    }
  }
  return excludedNetPurchaseIds;
}

function computeLiabilityNetCredit(
  entries: NonNullable<
    Awaited<ReturnType<CreditCardRepository['loadCardTransactions']>>[number]['entries']
  >,
  liabilityAccountId: string,
): number {
  let netCredit = 0;
  for (const e of entries) {
    if (e.accountId !== liabilityAccountId) continue;
    netCredit += e.entryType === 'CREDIT' ? Number(e.amount || 0) : -Number(e.amount || 0);
  }
  return netCredit;
}

function computeCalendarMonthNetPurchases(
  transactions: Awaited<ReturnType<CreditCardRepository['loadCardTransactions']>>,
  liabilityAccountId: string,
  excludedNetPurchaseIds: Set<string>,
  decimalPlaces: number,
): Record<string, number> {
  const calendarMonthNetPurchases: Record<string, number> = {};
  for (const tx of transactions) {
    if (excludedNetPurchaseIds.has(tx.id) || tx.originModule === 'BALANCE_ADJUSTMENT') continue;
    const entries = tx.entries || [];
    if (entries.some((e) => e.account?.systemRole === 'CAPITAL')) continue;
    if (entries.some((e) => Boolean(e.account?.isCashOrBank))) continue;

    const netCredit = computeLiabilityNetCredit(entries, liabilityAccountId);
    if (Math.abs(netCredit) > CREDIT_CARD_BALANCE_TOLERANCE) {
      const m = tx.accountingDate.substring(0, 7);
      calendarMonthNetPurchases[m] = roundCreditCardMoney(
        (calendarMonthNetPurchases[m] || 0) + netCredit,
        decimalPlaces,
      );
    }
  }
  return calendarMonthNetPurchases;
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
  const transactionsById = new Map(transactions.map((tx) => [tx.id, tx]));
  const cycleOverrides = await creditCardRepository.loadCycleOverridesForCard(card.id);
  const statements = card.statements || [];
  const plans = card.installmentPlans || [];
  const excludedLedgerIds = collectExcludedTransactionIds(statements, plans);
  const postedInterestTxIds = collectPostedInterestTransactionIds(plans);
  const excludedNetPurchaseIds = collectExcludedNetPurchaseIds(card, statements, plans);

  const ledgerMovements = extractLedgerMovementsForCard({
    liabilityAccountId: card.liabilityAccountId,
    openingTransactionId: card.openingTransactionId,
    excludedTransactionIds: excludedLedgerIds,
    postedInterestTxIds,
    transactions,
    decimalPlaces,
  });

  const earliestMovementDate = ledgerMovements.reduce<string | null>(
    (min, mv) => (!min || mv.date < min ? mv.date : min),
    null,
  );
  const latestRequiredPeriod =
    resolveLatestRequiredPeriod(addMonthsToPeriod(startMonth, monthsCount + 1), plans) ??
    addMonthsToPeriod(startMonth, monthsCount + 1);

  const { rawPlans, cycles } = computeCardCycleChain({
    card,
    statements,
    plans,
    transactionsById,
    ledgerMovements,
    cycleOverrides,
    todayIso,
    decimalPlaces,
    earliestMovementDate,
    latestRequiredPeriod,
    nowIso: new Date().toISOString(),
  });

  const cashPayments = ledgerMovements
    .filter((mv) => mv.kind === 'PAYMENT')
    .map((mv) => ({
      date: mv.date,
      amount: roundCreditCardMoney(Math.abs(mv.amount), decimalPlaces),
    }));

  const calendarMonthNetPurchases = computeCalendarMonthNetPurchases(
    transactions,
    card.liabilityAccountId,
    excludedNetPurchaseIds,
    decimalPlaces,
  );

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
