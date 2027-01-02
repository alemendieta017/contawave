import { Injectable } from '@nestjs/common';
import {
  buildCreditCardCycleWindows,
  CancelPendingInstallmentsRequest,
  CancelPendingInstallmentsRequestSchema,
  comparePeriods,
  CreditCardDetailResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { isControlAccount } from '../../../ledger/application/helpers/transaction-guards.helper';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../../domain/calculators/credit-card-calculator';
import { CreditCard, CreditCardInstallmentPlan } from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { collectInstallmentPostedTxIds } from '../helpers/credit-card-installment.helper';
import { getOrCreateDefaultInterestExpenseAccount } from '../helpers/credit-card-interest-account.helper';
import {
  buildCardPersistedSnapshots,
  resolvePeriodForCardDate,
} from '../helpers/credit-card-statement-window.helper';
import { CreditCardReadService } from '../services/credit-card-read.service';

@Injectable()
export class CancelPendingInstallmentsUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly creditCardReadService: CreditCardReadService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    planId: string,
    dto: CancelPendingInstallmentsRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = CancelPendingInstallmentsRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    let targetPeriod = parsed.effectiveDate.substring(0, 7);
    let resolvedRateToBase = 1;

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }
        if (card.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'No se pueden cancelar cuotas en una tarjeta archivada.',
          );
        }

        const plan = await this.creditCardRepository.findInstallmentPlan(planId, card.id);
        if (!plan) {
          throw new EntityNotFoundException('Plan de cuotas no encontrado');
        }
        if (plan.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'Solo se pueden cancelar cuotas pendientes de un plan en curso.',
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        resolvedRateToBase = rateToBase;

        targetPeriod = resolvePeriodForCardDate(card, parsed.effectiveDate, todayIso);

        const scheduled = (plan.installments || []).filter((i) => i.status === 'SCHEDULED');
        const billedInstallments = scheduled.filter(
          (i) => comparePeriods(i.targetStatementPeriod, targetPeriod) <= 0,
        );
        const futureInstallments = scheduled.filter(
          (i) => comparePeriods(i.targetStatementPeriod, targetPeriod) > 0,
        );

        const billedCapital = roundCreditCardMoney(
          billedInstallments.reduce((sum, i) => sum + Number(i.principalAmount), 0),
          decimals,
        );
        const futureCapital = roundCreditCardMoney(
          futureInstallments.reduce((sum, i) => sum + Number(i.principalAmount), 0),
          decimals,
        );

        if (parsed.mode === 'ACCELERATE' && futureInstallments.length === 0) {
          throw new DomainValidationException(
            'No existen cuotas futuras posteriores al resumen seleccionado para adelantar.',
          );
        }
        if (
          parsed.mode === 'REFUND' &&
          futureInstallments.length === 0 &&
          !(parsed.includeBilledCapital && billedCapital > 0)
        ) {
          throw new DomainValidationException(
            'No existen cuotas pendientes ni capital a devolver.',
          );
        }

        if (parsed.mode === 'REFUND') {
          const counterpartAcc = await this.resolveRefundCounterpartAccount(
            userId,
            parsed.counterpartAccountId || plan.categoryAccountId,
          );
          await this.cancelFutureInstallments(userId, card, futureInstallments, todayIso);
          await this.applyRefundMode({
            userId,
            card,
            plan,
            parsed,
            counterpartAccId: counterpartAcc.id!,
            targetPeriod,
            billedCapital,
            futureCapital,
            rateToBase,
          });
        } else {
          const feeAmount = roundCreditCardMoney(parsed.feeAmount ?? 0, decimals);
          const feeAccount =
            feeAmount > 0 ? await this.resolveFeeAccount(userId, parsed.feeExpenseAccountId) : null;
          await this.cancelFutureInstallments(userId, card, futureInstallments, todayIso);
          await this.applyAccelerateMode({
            userId,
            card,
            plan,
            parsed,
            feeAmount,
            feeAccountId: feeAccount?.id ?? null,
            targetPeriod,
            futureCapital,
            rateToBase,
          });
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        this.creditCardReadService.getCardDetail(userId, cardId, {
          requestedPeriod: targetPeriod,
          timezoneOffset,
          rateToBase: resolvedRateToBase,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }

  private async cancelFutureInstallments(
    userId: string,
    card: CreditCard,
    futureInstallments: NonNullable<CreditCardInstallmentPlan['installments']>,
    todayIso: string,
  ): Promise<void> {
    if (futureInstallments.length === 0) return;

    const maxPeriod = futureInstallments.reduce(
      (max, i) =>
        comparePeriods(i.targetStatementPeriod, max) > 0 ? i.targetStatementPeriod : max,
      futureInstallments[0].targetStatementPeriod,
    );
    const windows = buildCreditCardCycleWindows({
      openingDate: String(card.openingDate),
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      todayIso,
      persistedStatements: buildCardPersistedSnapshots(card.statements || []),
      latestRequiredPeriod: maxPeriod,
    });
    const windowByPeriod = new Map(windows.map((w) => [w.period, w]));

    for (const inst of futureInstallments) {
      const win = windowByPeriod.get(inst.targetStatementPeriod);
      if (win && win.closingDate > todayIso) {
        for (const txId of collectInstallmentPostedTxIds(inst)) {
          await this.systemAccountService.deleteTransactionWithBalances(userId, txId);
        }
        inst.interestTransactionId = null;
        inst.chargesTransactionIdsJson = {};
      }
      inst.status = 'CANCELLED';
      inst.interestPostingState = 'SKIPPED';
    }
    await this.creditCardRepository.saveInstallments(futureInstallments);
  }

  private async resolveRefundCounterpartAccount(
    userId: string,
    counterpartAccId: string,
  ): Promise<Account> {
    const counterpartAcc = await this.accountRepository.findById(counterpartAccId, userId);
    if (
      !counterpartAcc ||
      !counterpartAcc.id ||
      counterpartAcc.status !== 'ACTIVE' ||
      counterpartAcc.isCashOrBank
    ) {
      throw new DomainValidationException(
        'La cuenta contrapartida debe ser una cuenta no líquida activa.',
      );
    }
    if (isControlAccount(counterpartAcc) && counterpartAcc.systemRole !== 'CAPITAL') {
      throw new DomainValidationException('La cuenta contrapartida seleccionada no es válida.');
    }
    return counterpartAcc;
  }

  private async applyRefundMode(params: {
    userId: string;
    card: CreditCard;
    plan: CreditCardInstallmentPlan;
    parsed: ReturnType<typeof CancelPendingInstallmentsRequestSchema.parse>;
    counterpartAccId: string;
    targetPeriod: string;
    billedCapital: number;
    futureCapital: number;
    rateToBase: number;
  }): Promise<void> {
    const {
      userId,
      card,
      plan,
      parsed,
      counterpartAccId,
      targetPeriod,
      billedCapital,
      futureCapital,
      rateToBase,
    } = params;

    const creditCapital = parsed.includeBilledCapital ? Number(plan.totalCapital) : futureCapital;
    const refundedBilledCapital = parsed.includeBilledCapital ? billedCapital : 0;

    const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
      accountingDate: parsed.effectiveDate,
      description: `Devolución / cancelación · ${plan.description}`,
      debitAccountId: card.liabilityAccountId,
      creditAccountId: counterpartAccId,
      amountBase: roundCreditCardMoney(creditCapital * rateToBase, 4),
      originModule: 'CREDIT_CARD',
      originEntityId: card.id,
    });

    await this.creditCardRepository.saveInstallmentPlan({
      id: plan.id,
      creditCardId: plan.creditCardId,
      purchaseTransactionId: plan.purchaseTransactionId,
      description: plan.description,
      categoryAccountId: plan.categoryAccountId,
      interestExpenseAccountId: plan.interestExpenseAccountId,
      purchaseDate: plan.purchaseDate,
      totalCapital: plan.totalCapital,
      startInstallmentNumber: plan.startInstallmentNumber,
      installmentsCount: plan.installmentsCount,
      withInterest: plan.withInterest,
      isPreexisting: plan.isPreexisting,
      status: 'FINISHED',
      terminatedAtDate: parsed.effectiveDate,
      terminatedStatementPeriod: targetPeriod,
      acceleratedCapitalAmount: null,
      refundedBilledCapital,
      decayFeeTransactionId: null,
      refundTransactionId: transaction.id!,
    });
  }

  private async applyAccelerateMode(params: {
    userId: string;
    card: CreditCard;
    plan: CreditCardInstallmentPlan;
    parsed: ReturnType<typeof CancelPendingInstallmentsRequestSchema.parse>;
    feeAmount: number;
    feeAccountId: string | null;
    targetPeriod: string;
    futureCapital: number;
    rateToBase: number;
  }): Promise<void> {
    const {
      userId,
      card,
      plan,
      parsed,
      feeAmount,
      feeAccountId,
      targetPeriod,
      futureCapital,
      rateToBase,
    } = params;

    let decayFeeTransactionId: string | null = null;
    if (feeAmount > 0 && feeAccountId) {
      const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
        accountingDate: parsed.effectiveDate,
        description: `Comisión por adelanto de cuotas · ${plan.description}`,
        debitAccountId: feeAccountId,
        creditAccountId: card.liabilityAccountId,
        amountBase: roundCreditCardMoney(feeAmount * rateToBase, 4),
        originModule: 'CREDIT_CARD',
        originEntityId: card.id,
      });
      decayFeeTransactionId = transaction.id!;
    }

    await this.creditCardRepository.saveInstallmentPlan({
      id: plan.id,
      creditCardId: plan.creditCardId,
      purchaseTransactionId: plan.purchaseTransactionId,
      description: plan.description,
      categoryAccountId: plan.categoryAccountId,
      interestExpenseAccountId: plan.interestExpenseAccountId,
      purchaseDate: plan.purchaseDate,
      totalCapital: plan.totalCapital,
      startInstallmentNumber: plan.startInstallmentNumber,
      installmentsCount: plan.installmentsCount,
      withInterest: plan.withInterest,
      isPreexisting: plan.isPreexisting,
      status: 'FINISHED',
      terminatedAtDate: parsed.effectiveDate,
      terminatedStatementPeriod: targetPeriod,
      acceleratedCapitalAmount: futureCapital,
      refundedBilledCapital: null,
      decayFeeTransactionId,
      refundTransactionId: null,
    });
  }

  private async resolveFeeAccount(
    userId: string,
    feeExpenseAccountId?: string | null,
  ): Promise<Account> {
    if (feeExpenseAccountId) {
      const feeAccount = await this.accountRepository.findById(feeExpenseAccountId, userId);
      if (
        !feeAccount ||
        feeAccount.status !== 'ACTIVE' ||
        feeAccount.type !== 'EXPENSE' ||
        isControlAccount(feeAccount)
      ) {
        throw new DomainValidationException(
          'La categoría de comisión debe ser una cuenta de Gasto activa.',
        );
      }
      return feeAccount;
    }
    const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
    return getOrCreateDefaultInterestExpenseAccount(
      this.accountRepository,
      userId,
      userBaseCurrency.id,
    );
  }
}
