import { Injectable } from '@nestjs/common';
import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  roundCreditCardMoney,
  UpdateCreditCardRequest,
  UpdateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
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
import { CreditCardDueInterestService } from '../services/credit-card-due-interest.service';
import { CreditCardReadService } from '../services/credit-card-read.service';

@Injectable()
export class UpdateCreditCardUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly creditCardReadService: CreditCardReadService,
    private readonly dueInterestService: CreditCardDueInterestService,
  ) {}

  private async resolveAdjustmentCounterpart(
    userId: string,
    counterpartType: CreditCardCounterpartType,
    isIncrease: boolean,
    counterpartAccountId?: string | null,
  ): Promise<{ id: string; name: string }> {
    if (counterpartType === 'CAPITAL_ADJUSTMENT') {
      return this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL');
    }

    if (!counterpartAccountId) {
      throw new DomainValidationException(
        'Debe seleccionar una cuenta contrapartida para el ajuste.',
      );
    }

    const account = await this.accountRepository.findById(counterpartAccountId, userId);
    if (!account || !account.id) {
      throw new EntityNotFoundException('Cuenta contrapartida no encontrada');
    }
    if (account.status !== 'ACTIVE' || isControlAccount(account)) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" no está disponible como contrapartida de ajuste.`,
      );
    }

    if (counterpartType === 'CASH_TRANSFER') {
      if (!account.isCashOrBank) {
        throw new DomainValidationException(
          'Para pago o transferencia debe seleccionar una cuenta de Caja o Banco.',
        );
      }
      return { id: account.id, name: account.name };
    }

    // CATEGORY
    if (account.isCashOrBank) {
      throw new DomainValidationException(
        'Debe seleccionar una categoría de Gasto o Ingreso (no una cuenta líquida).',
      );
    }
    const expectedType = isIncrease ? 'EXPENSE' : 'INCOME';
    if (account.type !== expectedType) {
      throw new DomainValidationException(
        isIncrease
          ? 'Para aumentar la deuda con una categoría debe seleccionar una cuenta de Gasto.'
          : 'Para reducir la deuda con una categoría debe seleccionar una cuenta de Ingreso.',
      );
    }
    return { id: account.id, name: account.name };
  }

  async execute(
    userId: string,
    cardId: string,
    dto: UpdateCreditCardRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = UpdateCreditCardRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);

        if (parsed.balanceAdjustment) {
          await this.dueInterestService.materializeDueInterestsForCardInCurrentTx({
            userId,
            card,
            todayIso,
            rateToBase,
          });
        }

        let preDetail: CreditCardDetailResponse | null = null;
        if (parsed.balanceAdjustment || parsed.openCycleDates) {
          preDetail = await this.creditCardReadService.getCardDetail(userId, card.id, {
            timezoneOffset,
            rateToBase,
          });
        }
        const openCycle = preDetail
          ? (preDetail.cycles.find((c) => c.derivedStatus === 'OPEN') ??
            preDetail.cycles[preDetail.cycles.length - 1])
          : null;
        const latestClosedClosingDate = preDetail
          ? preDetail.cycles
              .filter((c) => c.derivedStatus === 'CLOSED')
              .reduce<string | null>(
                (max, c) => (!max || c.closingDate > max ? c.closingDate : max),
                null,
              )
          : null;

        // 1. Evaluate balanceAdjustment BEFORE mutating cycle dates/days
        if (parsed.balanceAdjustment) {
          await this.applyBalanceAdjustment({
            userId,
            card,
            adjustment: parsed.balanceAdjustment,
            currentTotalDebt: preDetail!.card.totalDebt,
            todayIso,
            latestClosedClosingDate,
            openCyclePeriod: openCycle?.period ?? null,
            decimals,
            rateToBase,
          });
        }

        // 2. Update metadata
        await this.updateCardMetadata(userId, card, parsed, decimals);

        // 3. Upsert openCycleDates
        if (parsed.openCycleDates && openCycle) {
          await this.upsertOpenCycleDates(
            card,
            openCycle.period,
            parsed.openCycleDates,
            latestClosedClosingDate,
            todayIso,
          );
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        this.creditCardReadService.getCardDetail(userId, cardId, {
          timezoneOffset,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }

  private async applyBalanceAdjustment(params: {
    userId: string;
    card: NonNullable<Awaited<ReturnType<CreditCardRepository['findById']>>>;
    adjustment: NonNullable<
      ReturnType<typeof UpdateCreditCardRequestSchema.parse>['balanceAdjustment']
    >;
    currentTotalDebt: number;
    todayIso: string;
    latestClosedClosingDate: string | null;
    openCyclePeriod: string | null;
    decimals: number;
    rateToBase: number;
  }): Promise<void> {
    const {
      userId,
      card,
      adjustment,
      currentTotalDebt,
      todayIso,
      latestClosedClosingDate,
      openCyclePeriod,
      decimals,
      rateToBase,
    } = params;
    if (card.status !== 'ACTIVE') {
      throw new DomainValidationException('No se puede editar el saldo de una tarjeta archivada.');
    }

    const targetTotalDebt = roundCreditCardMoney(adjustment.targetTotalDebt, decimals);
    const delta = roundCreditCardMoney(targetTotalDebt - currentTotalDebt, decimals);
    if (Math.abs(delta) < CREDIT_CARD_BALANCE_TOLERANCE) return;

    const hasExplicitDate = Boolean(adjustment.adjustmentDate);
    const adjustmentDate = adjustment.adjustmentDate || todayIso;

    if (hasExplicitDate && latestClosedClosingDate && adjustmentDate <= latestClosedClosingDate) {
      throw new DomainValidationException(
        'No se puede registrar un ajuste de saldo en una fecha perteneciente a un extracto ya cerrado.',
      );
    }

    const isIncrease = delta > 0;
    const counterpartAcc = await this.resolveAdjustmentCounterpart(
      userId,
      adjustment.counterpartType,
      isIncrease,
      adjustment.counterpartAccountId,
    );
    const isNormalPayment = !isIncrease && adjustment.counterpartType === 'CASH_TRANSFER';
    const amountBase = roundCreditCardMoney(Math.abs(delta) * rateToBase, 4);
    const description =
      adjustment.note?.trim() ||
      (isNormalPayment
        ? `Pago tarjeta ${card.name} (${counterpartAcc.name})`
        : `[Tarjeta] Ajuste de saldo · ${card.name}`);

    const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
      accountingDate: adjustmentDate,
      description,
      debitAccountId: isIncrease ? counterpartAcc.id : card.liabilityAccountId,
      creditAccountId: isIncrease ? card.liabilityAccountId : counterpartAcc.id,
      amountBase,
      originModule: 'MANUAL',
      originEntityId: null,
    });

    if (
      !hasExplicitDate &&
      latestClosedClosingDate &&
      adjustmentDate <= latestClosedClosingDate &&
      openCyclePeriod
    ) {
      await this.creditCardRepository.saveCycleOverride({
        creditCardId: card.id,
        transactionId: transaction.id!,
        targetStatementPeriod: openCyclePeriod,
      });
    }
  }

  private async updateCardMetadata(
    userId: string,
    card: NonNullable<Awaited<ReturnType<CreditCardRepository['findById']>>>,
    parsed: ReturnType<typeof UpdateCreditCardRequestSchema.parse>,
    decimals: number,
  ): Promise<void> {
    if (parsed.name !== undefined && parsed.name.trim() !== card.name) {
      const nextName = parsed.name.trim();
      const uniqueAccountName = await this.systemAccountService.resolveUniqueAccountName(
        userId,
        nextName,
        card.liabilityAccountId,
      );
      card.name = nextName;
      const liabilityAccount = await this.accountRepository.findById(
        card.liabilityAccountId,
        userId,
      );
      if (liabilityAccount) {
        liabilityAccount.name = uniqueAccountName;
        await this.accountRepository.save(liabilityAccount);
      }
    }

    if (parsed.defaultClosingDay !== undefined) {
      card.defaultClosingDay = parsed.defaultClosingDay;
    } else if (parsed.openCycleDates) {
      card.defaultClosingDay = Number(parsed.openCycleDates.closingDate.slice(8, 10));
    }

    if (parsed.defaultDueDay !== undefined) {
      card.defaultDueDay = parsed.defaultDueDay;
    } else if (parsed.openCycleDates) {
      card.defaultDueDay = Number(parsed.openCycleDates.dueDate.slice(8, 10));
    }

    if (parsed.creditLimit !== undefined) {
      card.creditLimit =
        parsed.creditLimit !== null ? roundCreditCardMoney(parsed.creditLimit, decimals) : null;
    }

    await this.creditCardRepository.saveCard({
      id: card.id,
      userId: card.userId,
      name: card.name,
      currencyId: card.currencyId,
      liabilityAccountId: card.liabilityAccountId,
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      creditLimit: card.creditLimit,
      openingDate: card.openingDate,
      openingTransactionId: card.openingTransactionId,
      status: card.status,
    });
  }

  private async upsertOpenCycleDates(
    card: NonNullable<Awaited<ReturnType<CreditCardRepository['findById']>>>,
    openCyclePeriod: string,
    openCycleDates: NonNullable<
      ReturnType<typeof UpdateCreditCardRequestSchema.parse>['openCycleDates']
    >,
    latestClosedClosingDate: string | null,
    todayIso: string,
  ): Promise<void> {
    if (card.status !== 'ACTIVE') {
      throw new DomainValidationException('No se pueden editar fechas de una tarjeta archivada.');
    }
    if (latestClosedClosingDate && openCycleDates.closingDate <= latestClosedClosingDate) {
      throw new DomainValidationException(
        'La fecha de cierre debe ser posterior al último resumen cerrado.',
      );
    }

    const existingSt = await this.creditCardRepository.findStatement(card.id, openCyclePeriod);
    if (existingSt && String(existingSt.closingDate).slice(0, 10) < todayIso) {
      throw new DomainValidationException('Este resumen ya cerró. Edítalo desde Ajustar resumen.');
    }

    await this.creditCardRepository.saveStatement(
      existingSt
        ? {
            ...existingSt,
            closingDate: openCycleDates.closingDate,
            dueDate: openCycleDates.dueDate,
          }
        : {
            creditCardId: card.id,
            statementPeriod: openCyclePeriod,
            closingDate: openCycleDates.closingDate,
            dueDate: openCycleDates.dueDate,
            nextClosingDate: null,
            nextDueDate: null,
            minimumPayment: null,
            closingChargesJson: [],
            closingChargesTransactionId: null,
            balanceAdjustmentMetaJson: null,
            balanceAdjustmentTransactionId: null,
          },
    );
  }
}
