import { Injectable } from '@nestjs/common';
import {
  buildCreditCardCycleWindows,
  comparePeriods,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { resolveTodayIso } from '../../domain/calculators/credit-card-calculator';
import {
  CreditCard,
  CreditCardInstallment,
  CreditCardInstallmentPlan,
} from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { getOrCreateDefaultInterestExpenseAccount } from '../helpers/credit-card-interest-account.helper';
import { buildCardPersistedSnapshots } from '../helpers/credit-card-statement-window.helper';

export interface MaterializeDueInterestsParams {
  userId: string;
  card: CreditCard;
  todayIso: string;
  rateToBase: number;
  getDefaultInterestAcc?: () => Promise<Account>;
}

interface PendingInterestCandidate {
  plan: CreditCardInstallmentPlan;
  inst: CreditCardInstallment;
  roundedInterest: number;
}

function hasPendingChargeInstallment(inst: CreditCardInstallment): boolean {
  const charges = inst.chargesJson || {};
  const postedIds = inst.chargesTransactionIdsJson || {};
  return Object.entries(charges).some(([key, val]) => Number(val || 0) > 0 && !postedIds[key]);
}

function hasPendingInterestInstallment(card: CreditCard): boolean {
  return (card.installmentPlans || []).some(
    (plan) =>
      plan.status === 'ACTIVE' &&
      (plan.installments || []).some(
        (inst) =>
          inst.status === 'SCHEDULED' &&
          ((inst.interestPostingState === 'PENDING' && Number(inst.interestAmount || 0) > 0) ||
            hasPendingChargeInstallment(inst)),
      ),
  );
}

function collectPendingCandidates(card: CreditCard, decimals: number): PendingInterestCandidate[] {
  const candidates: PendingInterestCandidate[] = [];
  for (const plan of card.installmentPlans || []) {
    if (plan.status !== 'ACTIVE') continue;
    for (const inst of plan.installments || []) {
      if (inst.status !== 'SCHEDULED') continue;
      const roundedInterest =
        inst.interestPostingState === 'PENDING'
          ? roundCreditCardMoney(Number(inst.interestAmount || 0), decimals)
          : 0;
      const hasPendingCharge = hasPendingChargeInstallment(inst);
      if (roundedInterest <= 0 && !hasPendingCharge) continue;
      candidates.push({ plan, inst, roundedInterest });
    }
  }
  return candidates;
}

@Injectable()
export class CreditCardDueInterestService {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private createDefaultInterestResolver(userId: string): () => Promise<Account> {
    let cached: Account | null = null;
    return async () => {
      if (!cached) {
        const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
        cached = await getOrCreateDefaultInterestExpenseAccount(
          this.accountRepository,
          userId,
          userBaseCurrency.id,
        );
      }
      return cached;
    };
  }

  private async resolveInterestAccountId(
    userId: string,
    planInterestAccountId: string | null | undefined,
    getDefaultInterestAcc: () => Promise<Account>,
  ): Promise<string> {
    if (planInterestAccountId) {
      const explicitAcc = await this.accountRepository.findById(planInterestAccountId, userId);
      if (explicitAcc && explicitAcc.status === 'ACTIVE') {
        return explicitAcc.id!;
      }
    }
    return (await getDefaultInterestAcc()).id!;
  }

  async ensureUpToDateForUser(userId: string, timezoneOffset?: number): Promise<number> {
    const hasPending =
      await this.creditCardRepository.hasPendingInstallmentInterestsForUser(userId);
    if (!hasPending) {
      return 0;
    }

    const todayIso = resolveTodayIso(timezoneOffset);

    return this.txManager.runInTransaction(
      async () => {
        await this.creditCardRepository.acquireDueInterestUserLock(userId);
        const activeCards = (await this.creditCardRepository.findByUser(userId, 'ACTIVE')) || [];
        const candidateCards = activeCards.filter(hasPendingInterestInstallment);
        if (candidateCards.length === 0) {
          return 0;
        }

        const rateMap = await this.userCurrencyService.getRateMapForUser(userId);
        const getDefaultInterestAcc = this.createDefaultInterestResolver(userId);
        let materializedCount = 0;

        for (const card of candidateCards) {
          const fallbackRate = Number(card.currency?.rateToBase || 1);
          const rateToBase = rateMap.get(card.currencyId) ?? (fallbackRate > 0 ? fallbackRate : 1);
          materializedCount += await this.materializeDueInterestsForCardInCurrentTx({
            userId,
            card,
            todayIso,
            rateToBase,
            getDefaultInterestAcc,
          });
        }

        return materializedCount;
      },
      { isolation: 'SERIALIZABLE' },
    );
  }

  private async materializePendingChargesForInstallment(params: {
    userId: string;
    card: CreditCard;
    plan: CreditCardInstallmentPlan;
    inst: CreditCardInstallment;
    closingDate: string;
    decimals: number;
    rateToBase: number;
    getDefaultInterestAcc: () => Promise<Account>;
  }): Promise<Record<string, string>> {
    const { userId, card, plan, inst, closingDate, decimals, rateToBase, getDefaultInterestAcc } =
      params;
    const nextChargeTxIds: Record<string, string> = {
      ...(inst.chargesTransactionIdsJson || {}),
    };
    const rulesByKey = new Map((plan.chargeRulesJson || []).map((r) => [r.clientKey, r]));
    for (const [key, rawAmt] of Object.entries(inst.chargesJson || {})) {
      const amt = roundCreditCardMoney(Number(rawAmt || 0), decimals);
      if (amt <= 0 || nextChargeTxIds[key]) continue;
      const rule = rulesByKey.get(key);
      const chargeAccId = await this.resolveInterestAccountId(
        userId,
        rule?.expenseAccountId ?? plan.interestExpenseAccountId,
        getDefaultInterestAcc,
      );
      const amountBase = roundCreditCardMoney(amt * rateToBase, 4);
      const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
        accountingDate: closingDate,
        description: `${rule?.name || key} cuota ${inst.installmentNumber}/${plan.installmentsCount} · ${plan.description}`,
        debitAccountId: chargeAccId,
        creditAccountId: card.liabilityAccountId,
        amountBase,
        originModule: 'MANUAL',
        originEntityId: null,
      });
      nextChargeTxIds[key] = transaction.id!;
    }
    return nextChargeTxIds;
  }

  async materializeDueInterestsForCardInCurrentTx(
    params: MaterializeDueInterestsParams,
  ): Promise<number> {
    const { userId, card, todayIso, rateToBase } = params;
    const decimals = card.currency?.decimalPlaces ?? 0;
    const candidates = collectPendingCandidates(card, decimals);
    if (candidates.length === 0) {
      return 0;
    }

    let minPeriod = candidates[0].inst.targetStatementPeriod;
    let maxPeriod = candidates[0].inst.targetStatementPeriod;
    let earliestDate = String(card.openingDate);
    for (const c of candidates) {
      if (comparePeriods(c.inst.targetStatementPeriod, minPeriod) < 0) {
        minPeriod = c.inst.targetStatementPeriod;
      }
      if (comparePeriods(c.inst.targetStatementPeriod, maxPeriod) > 0) {
        maxPeriod = c.inst.targetStatementPeriod;
      }
      const planDate = String(c.plan.purchaseDate);
      if (planDate < earliestDate) earliestDate = planDate;
    }
    const minPeriodStart = `${minPeriod}-01`;
    if (minPeriodStart < earliestDate) earliestDate = minPeriodStart;

    const windows = buildCreditCardCycleWindows({
      openingDate: String(card.openingDate),
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      todayIso,
      persistedStatements: buildCardPersistedSnapshots(card.statements || []),
      earliestMovementDate: earliestDate,
      latestRequiredPeriod: maxPeriod,
    });
    const windowByPeriod = new Map(windows.map((w) => [w.period, w]));

    const dueItems = candidates
      .map((c) => ({ ...c, win: windowByPeriod.get(c.inst.targetStatementPeriod) }))
      .filter((item): item is PendingInterestCandidate & { win: (typeof windows)[number] } =>
        Boolean(item.win && item.win.closingDate <= todayIso),
      )
      .sort(
        (a, b) =>
          comparePeriods(a.inst.targetStatementPeriod, b.inst.targetStatementPeriod) ||
          a.inst.installmentNumber - b.inst.installmentNumber,
      );

    if (dueItems.length === 0) {
      return 0;
    }

    const getDefaultInterestAcc =
      params.getDefaultInterestAcc ?? this.createDefaultInterestResolver(userId);
    const updatedInstallments: CreditCardInstallment[] = [];

    for (const { plan, inst, roundedInterest, win } of dueItems) {
      let nextInterestTxId = inst.interestTransactionId;
      let nextInterestState = inst.interestPostingState;

      if (roundedInterest > 0 && inst.interestPostingState === 'PENDING') {
        const interestAccId = await this.resolveInterestAccountId(
          userId,
          plan.interestExpenseAccountId,
          getDefaultInterestAcc,
        );
        const amountBase = roundCreditCardMoney(roundedInterest * rateToBase, 4);
        const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
          accountingDate: win.closingDate,
          description: `Interés cuota ${inst.installmentNumber}/${plan.installmentsCount} · ${plan.description}`,
          debitAccountId: interestAccId,
          creditAccountId: card.liabilityAccountId,
          amountBase,
          originModule: 'MANUAL',
          originEntityId: null,
        });
        nextInterestTxId = transaction.id!;
        nextInterestState = 'POSTED';
      }

      const nextChargeTxIds = await this.materializePendingChargesForInstallment({
        userId,
        card,
        plan,
        inst,
        closingDate: win.closingDate,
        decimals,
        rateToBase,
        getDefaultInterestAcc,
      });

      const updated: CreditCardInstallment = {
        ...inst,
        interestTransactionId: nextInterestTxId,
        interestPostingState: nextInterestState,
        chargesTransactionIdsJson: nextChargeTxIds,
      };
      updatedInstallments.push(updated);
    }

    await this.creditCardRepository.saveInstallments(updatedInstallments);
    return updatedInstallments.length;
  }
}
