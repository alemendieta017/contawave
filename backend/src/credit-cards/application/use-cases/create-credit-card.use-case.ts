import { Injectable } from '@nestjs/common';
import {
  addMonthsToPeriod,
  computeCycleDatesForPeriod,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreateCreditCardRequest,
  CreateCreditCardRequestSchema,
  CreditCardDetailResponse,
  PreexistingInstallmentInput,
  resolveCreditCardOnboardingSchedule,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { CurrencyRepository } from '../../../currencies/domain/repositories/currency.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { isControlAccount } from '../../../ledger/application/helpers/transaction-guards.helper';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../../domain/calculators/credit-card-calculator';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { validateCreditCardChargeRules } from '../helpers/credit-card-installment.helper';
import { getOrCreateDefaultInterestExpenseAccount } from '../helpers/credit-card-interest-account.helper';
import { CreditCardReadService } from '../services/credit-card-read.service';

interface NormalizedPreexistingPlan {
  item: PreexistingInstallmentInput;
  totalCapital: number;
  withInterest: boolean;
  rows: Array<{
    installmentNumber: number;
    targetStatementPeriod: string;
    principalAmount: number;
    interestAmount: number;
    charges?: Record<string, number>;
    manualOverrides?: string[];
  }>;
}

@Injectable()
export class CreateCreditCardUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly currencyRepository: CurrencyRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly creditCardReadService: CreditCardReadService,
  ) {}

  private async resolveCounterpartAccount(
    userId: string,
    counterpartType: 'CASH_TRANSFER' | 'CATEGORY' | 'CAPITAL_ADJUSTMENT',
    counterpartAccountId?: string | null,
  ): Promise<{ id: string; name: string }> {
    if (counterpartType === 'CAPITAL_ADJUSTMENT') {
      return this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL');
    }

    if (!counterpartAccountId) {
      throw new DomainValidationException('Debe seleccionar una cuenta contrapartida.');
    }

    const account = await this.accountRepository.findById(counterpartAccountId, userId);
    if (!account || !account.id) {
      throw new EntityNotFoundException('Cuenta contrapartida no encontrada');
    }
    if (account.status === 'INACTIVE') {
      throw new DomainValidationException(`La cuenta "${account.name}" está inactiva`);
    }
    if (isControlAccount(account)) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" es una cuenta de control y no puede usarse como contrapartida.`,
      );
    }

    if (counterpartType === 'CASH_TRANSFER') {
      if (!account.isCashOrBank) {
        throw new DomainValidationException(
          `La cuenta "${account.name}" debe ser líquida (Caja o Banco).`,
        );
      }
      return { id: account.id, name: account.name };
    }

    // CATEGORY
    if (account.isCashOrBank || (account.type !== 'EXPENSE' && account.type !== 'INCOME')) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" debe ser una categoría de Gasto o Ingreso.`,
      );
    }
    return { id: account.id, name: account.name };
  }

  private normalizePreexistingPlans(
    preexisting: PreexistingInstallmentInput[],
    defaultFirstPeriod: string,
    decimals: number,
  ): NormalizedPreexistingPlan[] {
    return preexisting.map((item) => {
      if (item.installments && item.installments.length > 0) {
        const rows = item.installments.map((r) => ({
          installmentNumber: r.installmentNumber,
          targetStatementPeriod: r.targetStatementPeriod,
          principalAmount: roundCreditCardMoney(r.principalAmount, decimals),
          interestAmount: roundCreditCardMoney(r.interestAmount ?? 0, decimals),
          charges: r.charges ?? {},
          manualOverrides: r.manualOverrides ?? [],
        }));
        const totalCapital = roundCreditCardMoney(
          rows.reduce((sum, r) => sum + r.principalAmount, 0),
          decimals,
        );
        const withInterest = Boolean(item.withInterest) || rows.some((r) => r.interestAmount > 0);
        return { item, totalCapital, withInterest, rows };
      }

      const remainingCount = item.installmentsCount - item.startInstallmentNumber + 1;
      const principalPerInst = roundCreditCardMoney(item.principalPerInstallment ?? 0, decimals);
      const interestPerInst = item.withInterest
        ? roundCreditCardMoney(item.interestPerInstallment ?? 0, decimals)
        : 0;
      const firstPeriod = item.firstStatementPeriod || defaultFirstPeriod;
      const rows = Array.from({ length: remainingCount }, (_, offset) => ({
        installmentNumber: item.startInstallmentNumber + offset,
        targetStatementPeriod: addMonthsToPeriod(firstPeriod, offset),
        principalAmount: principalPerInst,
        interestAmount: interestPerInst,
      }));
      const totalCapital = roundCreditCardMoney(principalPerInst * remainingCount, decimals);
      return { item, totalCapital, withInterest: Boolean(item.withInterest), rows };
    });
  }

  async createCard(
    userId: string,
    dto: CreateCreditCardRequest,
    timezoneOffset?: number,
  ): Promise<string> {
    const parsed = CreateCreditCardRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    return this.txManager.runInTransaction(
      async () => {
        const currency = parsed.currencyId
          ? await this.currencyRepository.findById(parsed.currencyId)
          : await this.userCurrencyService.getUserBaseCurrency(userId);

        if (!currency) {
          throw new EntityNotFoundException('Moneda de la tarjeta no encontrada');
        }

        const decimals = currency.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, currency.id);
        const openingDate = parsed.openingDate || todayIso;
        const totalDebtInput = roundCreditCardMoney(parsed.openingBalance ?? 0, decimals);
        const preexisting = parsed.preexistingInstallments || [];
        const hasRealDates = Boolean(parsed.nextClosingDate && parsed.nextDueDate);
        const hasExistingState =
          totalDebtInput > 0 || preexisting.length > 0 || parsed.openingMode === 'EXISTING';

        const schedule = resolveCreditCardOnboardingSchedule({
          todayIso,
          openingDate,
          openingBalance: totalDebtInput,
          nextClosingDate: parsed.nextClosingDate,
          nextDueDate: parsed.nextDueDate,
          defaultClosingDay: parsed.defaultClosingDay,
          defaultDueDay: parsed.defaultDueDay,
        });

        const normalizedPlans = this.normalizePreexistingPlans(
          preexisting,
          schedule.openCyclePeriod,
          decimals,
        );

        // In the 4-data real-date flow, openingBalance represents total debt today (carve-out).
        let openingStatementBalance = totalDebtInput;
        if (hasRealDates && normalizedPlans.length > 0) {
          const plansCapitalSum = roundCreditCardMoney(
            normalizedPlans.reduce((sum, p) => sum + p.totalCapital, 0),
            decimals,
          );
          if (plansCapitalSum > totalDebtInput + CREDIT_CARD_BALANCE_TOLERANCE) {
            throw new DomainValidationException(
              'El capital de las cuotas supera tu deuda total hoy.',
            );
          }
          openingStatementBalance = roundCreditCardMoney(
            Math.max(0, totalDebtInput - plansCapitalSum),
            decimals,
          );
        }

        const closedPeriodInstallmentsCapital = schedule.shouldPersistClosedOpeningStatement
          ? roundCreditCardMoney(
              normalizedPlans.reduce(
                (sum, plan) =>
                  sum +
                  plan.rows
                    .filter((r) => r.targetStatementPeriod === schedule.openingStatementPeriod)
                    .reduce((rs, r) => rs + r.principalAmount, 0),
                0,
              ),
              decimals,
            )
          : 0;

        const uniqueAccountName = await this.systemAccountService.resolveUniqueAccountName(
          userId,
          parsed.name,
        );

        const liabilityAccount = await this.accountRepository.save(
          new Account(
            undefined,
            userId,
            uniqueAccountName,
            'LIABILITY',
            currency.id,
            null,
            'ACTIVE',
            false,
            null,
            null,
            true,
            'CREDIT_CARD',
          ),
        );

        const card = await this.creditCardRepository.saveCard({
          userId,
          name: parsed.name.trim(),
          currencyId: currency.id,
          liabilityAccountId: liabilityAccount.id!,
          defaultClosingDay: schedule.defaultClosingDay,
          defaultDueDay: schedule.defaultDueDay,
          creditLimit:
            parsed.creditLimit !== undefined && parsed.creditLimit !== null
              ? roundCreditCardMoney(parsed.creditLimit, decimals)
              : null,
          openingDate,
          openingTransactionId: null,
          status: 'ACTIVE',
        });

        if (hasExistingState) {
          await this.seedExistingCardState({
            userId,
            card,
            parsed,
            todayIso,
            openingDate,
            openingStatementBalance,
            normalizedPlans,
            closedPeriodInstallmentsCapital,
            schedule,
            hasRealDates,
            decimals,
            rateToBase,
          });
        } else if (schedule.shouldPersistOpenStatementDates) {
          await this.persistOpenStatement(card.id, schedule);
        }

        return card.id;
      },
      { isolation: 'SERIALIZABLE' },
    );
  }

  private async seedExistingCardState(params: {
    userId: string;
    card: {
      id: string;
      name: string;
      liabilityAccountId: string;
      openingTransactionId: string | null;
    };
    parsed: ReturnType<typeof CreateCreditCardRequestSchema.parse>;
    todayIso: string;
    openingDate: string;
    openingStatementBalance: number;
    normalizedPlans: NormalizedPreexistingPlan[];
    closedPeriodInstallmentsCapital: number;
    schedule: ReturnType<typeof resolveCreditCardOnboardingSchedule>;
    hasRealDates: boolean;
    decimals: number;
    rateToBase: number;
  }): Promise<void> {
    const {
      userId,
      parsed,
      todayIso,
      openingDate,
      openingStatementBalance,
      normalizedPlans,
      closedPeriodInstallmentsCapital,
      schedule,
      hasRealDates,
      decimals,
      rateToBase,
    } = params;
    let card = params.card;

    const counterpartAccount =
      openingStatementBalance > 0 || normalizedPlans.length > 0
        ? await this.resolveCounterpartAccount(
            userId,
            parsed.counterpartType || 'CAPITAL_ADJUSTMENT',
            parsed.counterpartAccountId,
          )
        : null;

    let openingTransactionId: string | null = null;
    if (openingStatementBalance > CREDIT_CARD_BALANCE_TOLERANCE && counterpartAccount) {
      const amountBase = roundCreditCardMoney(openingStatementBalance * rateToBase, 4);
      const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
        accountingDate: openingDate,
        description: `[Tarjeta] Saldo inicial · ${card.name}`,
        debitAccountId: counterpartAccount.id,
        creditAccountId: card.liabilityAccountId,
        amountBase,
        originModule: 'CREDIT_CARD',
        originEntityId: card.id,
      });
      openingTransactionId = transaction.id!;
      card = await this.creditCardRepository.saveCard({
        ...(card as Parameters<CreditCardRepository['saveCard']>[0]),
        openingTransactionId,
      });

      if (schedule.requiresOpeningCycleOverride) {
        await this.creditCardRepository.saveCycleOverride({
          creditCardId: card.id,
          transactionId: openingTransactionId,
          targetStatementPeriod: schedule.openingStatementPeriod,
        });
      }
    }

    for (const planNorm of normalizedPlans) {
      await this.seedPreexistingPlan({
        userId,
        cardId: card.id,
        liabilityAccountId: card.liabilityAccountId,
        todayIso,
        openingDate,
        planNorm,
        counterpartAccount,
        schedule,
        rateToBase,
      });
    }

    const closedOpeningTotal = roundCreditCardMoney(
      openingStatementBalance + (hasRealDates ? closedPeriodInstallmentsCapital : 0),
      decimals,
    );

    if (
      schedule.shouldPersistClosedOpeningStatement &&
      (!hasRealDates || closedOpeningTotal > CREDIT_CARD_BALANCE_TOLERANCE)
    ) {
      await this.creditCardRepository.saveStatement({
        creditCardId: card.id,
        statementPeriod: schedule.openingStatementPeriod,
        closingDate: schedule.openingStatementClosingDate,
        dueDate: schedule.openingStatementDueDate,
        nextClosingDate: schedule.openCycleClosingDate,
        nextDueDate: schedule.openCycleDueDate,
        minimumPayment: null,
        closingChargesJson: [],
        closingChargesTransactionId: null,
        balanceAdjustmentMetaJson: null,
        balanceAdjustmentTransactionId: null,
      });
    } else if (schedule.shouldPersistOpenStatementDates || hasRealDates) {
      await this.persistOpenStatement(card.id, schedule);
    }

    if (openingTransactionId) {
      await this.creditCardRepository.updateTransactionOrigin(openingTransactionId, card.id);
    }
  }

  private async seedPreexistingPlan(params: {
    userId: string;
    cardId: string;
    liabilityAccountId: string;
    todayIso: string;
    openingDate: string;
    planNorm: NormalizedPreexistingPlan;
    counterpartAccount: { id: string; name: string } | null;
    schedule: ReturnType<typeof resolveCreditCardOnboardingSchedule>;
    rateToBase: number;
  }): Promise<void> {
    const {
      userId,
      cardId,
      liabilityAccountId,
      todayIso,
      openingDate,
      planNorm,
      counterpartAccount,
      schedule,
      rateToBase,
    } = params;
    const { item, totalCapital, withInterest, rows } = planNorm;
    const planCounterpart = item.categoryAccountId
      ? await this.resolveCounterpartAccount(userId, 'CATEGORY', item.categoryAccountId)
      : counterpartAccount ||
        (await this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL'));

    const planAmountBase = roundCreditCardMoney(totalCapital * rateToBase, 4);
    const { transaction: purchaseTx } = await this.systemAccountService.postDoubleEntry(userId, {
      accountingDate: openingDate,
      description: `[Tarjeta] Cuotas vigentes · ${item.description}`,
      debitAccountId: planCounterpart.id,
      creditAccountId: liabilityAccountId,
      amountBase: planAmountBase,
      originModule: 'CREDIT_CARD',
      originEntityId: cardId,
    });

    const interestExpenseAccountId = withInterest
      ? await this.resolvePlanInterestAccountId(userId, item.interestExpenseAccountId)
      : null;

    const validatedChargeRules = await validateCreditCardChargeRules(
      this.accountRepository,
      userId,
      item.chargeRules || [],
    );

    const lastRowNumber = rows.length > 0 ? Math.max(...rows.map((r) => r.installmentNumber)) : 1;
    const effectiveInstallmentsCount = Math.max(item.installmentsCount, lastRowNumber);

    const savedPlan = await this.creditCardRepository.saveInstallmentPlan({
      creditCardId: cardId,
      purchaseTransactionId: purchaseTx.id!,
      description: item.description.trim(),
      categoryAccountId: planCounterpart.id,
      interestExpenseAccountId,
      purchaseDate: openingDate,
      totalCapital,
      startInstallmentNumber: item.startInstallmentNumber,
      installmentsCount: effectiveInstallmentsCount,
      withInterest,
      annualRate: roundCreditCardMoney(item.annualRate ?? 0, 4),
      isEstimated: Boolean(item.isEstimated),
      chargeRulesJson: validatedChargeRules,
      calculatorMetaJson: item.calculatorMeta ?? null,
      isPreexisting: true,
      status: 'ACTIVE',
      terminatedAtDate: null,
      terminatedStatementPeriod: null,
      acceleratedCapitalAmount: null,
      refundedBilledCapital: null,
      decayFeeTransactionId: null,
      refundTransactionId: null,
    });

    const instRows = rows.map((r) => {
      const interestAmount = withInterest ? r.interestAmount : 0;
      const isClosedOpeningRow =
        schedule.shouldPersistClosedOpeningStatement &&
        r.targetStatementPeriod === schedule.openingStatementPeriod;
      const rowClosingDate =
        r.targetStatementPeriod === schedule.openCyclePeriod
          ? schedule.openCycleClosingDate
          : computeCycleDatesForPeriod(
              r.targetStatementPeriod,
              schedule.defaultClosingDay,
              schedule.defaultDueDay,
            ).closingDate;
      const shouldSkipInterest =
        !withInterest || interestAmount <= 0 || isClosedOpeningRow || rowClosingDate < todayIso;

      return {
        planId: savedPlan.id,
        installmentNumber: r.installmentNumber,
        targetStatementPeriod: r.targetStatementPeriod,
        principalAmount: r.principalAmount,
        interestAmount,
        interestTransactionId: null,
        interestPostingState: (shouldSkipInterest ? 'SKIPPED' : 'PENDING') as 'SKIPPED' | 'PENDING',
        chargesJson: r.charges ?? {},
        manualOverridesJson: r.manualOverrides ?? [],
        chargesTransactionIdsJson: {},
        status: 'SCHEDULED' as const,
      };
    });
    await this.creditCardRepository.saveInstallments(instRows);
  }

  private async resolvePlanInterestAccountId(
    userId: string,
    requestedAccountId?: string | null,
  ): Promise<string> {
    if (requestedAccountId) {
      const expAcc = await this.resolveCounterpartAccount(userId, 'CATEGORY', requestedAccountId);
      return expAcc.id;
    }
    const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
    const defExp = await getOrCreateDefaultInterestExpenseAccount(
      this.accountRepository,
      userId,
      userBaseCurrency.id,
    );
    return defExp.id!;
  }

  private persistOpenStatement(
    creditCardId: string,
    schedule: {
      openCyclePeriod: string;
      openCycleClosingDate: string;
      openCycleDueDate: string;
    },
  ) {
    return this.creditCardRepository.saveStatement({
      creditCardId,
      statementPeriod: schedule.openCyclePeriod,
      closingDate: schedule.openCycleClosingDate,
      dueDate: schedule.openCycleDueDate,
      nextClosingDate: null,
      nextDueDate: null,
      minimumPayment: null,
      closingChargesJson: [],
      closingChargesTransactionId: null,
      balanceAdjustmentMetaJson: null,
      balanceAdjustmentTransactionId: null,
    });
  }

  async execute(
    userId: string,
    dto: CreateCreditCardRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const cardId = await this.createCard(userId, dto, timezoneOffset);

    return this.txManager.runInTransaction(
      async () =>
        this.creditCardReadService.getCardDetail(userId, cardId, {
          timezoneOffset,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
