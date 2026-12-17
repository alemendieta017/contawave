import { NotFoundException } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import {
  addMonthsToPeriod,
  buildCreditCardCycleWindows,
  CashFlowDirection,
  computeCreditCardPaymentPlan,
  computeCreditCardStatementChain,
  CreditCardPaymentPlanResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { BudgetEntity } from '../../infrastructure/database/entities/budget.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardPaymentPlanEntity } from '../../infrastructure/database/entities/credit-card-payment-plan.entity';
import { PeriodEntity } from '../../infrastructure/database/entities/period.entity';
import {
  extractLedgerMovementsForCard,
  resolveTodayIso,
} from '../../domain/credit-cards/credit-card-calculator';
import {
  buildPersistedSnapshots,
  buildRawPlans,
  loadCardTransactions,
  loadCycleOverridesForCard,
} from './credit-card-mapper';
import type { UserCurrencyService } from '../currencies/user-currency.service';

export interface BuildPaymentPlanOptions {
  monthsCount?: number;
  timezoneOffset?: number;
  referenceDate?: string; // YYYY-MM-DD override for deterministic Forecast / tests
  rateToBase?: number;
  userCurrencyService?: UserCurrencyService;
}

export async function loadQ2BudgetOutflowsByPeriod(
  em: EntityManager,
  userId: string,
  startMonth: string,
  monthsCount: number,
): Promise<Record<string, number>> {
  const result: Record<string, number> = {};
  if (typeof em?.find !== 'function') {
    return result;
  }

  const targetMonths = Array.from({ length: monthsCount }, (_, i) =>
    addMonthsToPeriod(startMonth, i),
  );
  const periods =
    (await em.find(PeriodEntity, {
      where: { userId, name: In(targetMonths) },
    })) || [];
  if (periods.length === 0) {
    return result;
  }

  const periodIdToName = new Map<string, string>();
  for (const p of periods) {
    periodIdToName.set(p.id, p.name);
  }

  const budgets =
    (await em.find(BudgetEntity, {
      where: { userId, periodId: In(periods.map((p) => p.id)) },
      relations: ['items', 'items.account'],
    })) || [];

  for (const b of budgets) {
    const pName = periodIdToName.get(b.periodId);
    if (!pName) continue;
    let totalQ2 = 0;
    for (const item of b.items || []) {
      const acc = item.account;
      if (!acc || acc.type !== 'EXPENSE') continue;
      if (item.cashFlowDirection === CashFlowDirection.INGRESO_EFECTIVO) continue;
      totalQ2 += Math.abs(Number(item.amount || 0));
    }
    result[pName] = Number(totalQ2.toFixed(4));
  }

  return result;
}

export async function buildCreditCardPaymentPlanForCard(
  em: EntityManager,
  userId: string,
  cardOrId: string | CreditCardEntity,
  options: BuildPaymentPlanOptions = {},
): Promise<CreditCardPaymentPlanResponse> {
  const card =
    typeof cardOrId === 'string'
      ? await em.findOne(CreditCardEntity, {
          where: { id: cardOrId, userId },
          relations: [
            'currency',
            'liabilityAccount',
            'statements',
            'installmentPlans',
            'installmentPlans.installments',
            'installmentPlans.categoryAccount',
            'installmentPlans.interestExpenseAccount',
          ],
        })
      : cardOrId;

  if (!card) {
    throw new NotFoundException('Tarjeta de crédito no encontrada');
  }

  const todayIso = options.referenceDate || resolveTodayIso(options.timezoneOffset);
  const monthsCount = Math.max(1, Math.min(24, Math.floor(options.monthsCount ?? 12)));
  const startMonth = todayIso.substring(0, 7);
  const decimalPlaces = card.currency?.decimalPlaces ?? 0;
  const rateToBase =
    options.rateToBase !== undefined && options.rateToBase > 0
      ? options.rateToBase
      : options.userCurrencyService
        ? await options.userCurrencyService.getRateToBase(userId, card.currencyId, em)
        : Number(card.currency?.rateToBase || 1) > 0
          ? Number(card.currency.rateToBase)
          : 1;

  const transactions = await loadCardTransactions(em, userId, card.liabilityAccountId);
  const transactionsById = new Map<string, (typeof transactions)[number]>();
  for (const tx of transactions) {
    transactionsById.set(tx.id, tx);
  }

  const cycleOverrides = await loadCycleOverridesForCard(em, card.id);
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

  const planRows =
    typeof em.find === 'function'
      ? (await em.find(CreditCardPaymentPlanEntity, { where: { creditCardId: card.id } })) || []
      : [];

  const q2BudgetOutflowBaseByPeriod = await loadQ2BudgetOutflowsByPeriod(
    em,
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
