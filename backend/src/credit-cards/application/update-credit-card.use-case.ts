import { Injectable } from '@nestjs/common';
import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  roundCreditCardMoney,
  UpdateCreditCardRequest,
  UpdateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { isControlAccount } from '../../ledger/application/transaction-guards';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../domain/credit-card-calculator';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class UpdateCreditCardUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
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

        let preDetail: CreditCardDetailResponse | null = null;
        if (parsed.balanceAdjustment || parsed.openCycleDates) {
          preDetail = await buildCreditCardDetail(this.creditCardRepository, userId, card.id, {
            timezoneOffset,
            rateToBase,
          });
        }

        // 1. Evaluate balanceAdjustment BEFORE mutating cycle dates/days
        if (parsed.balanceAdjustment) {
          if (card.status !== 'ACTIVE') {
            throw new DomainValidationException(
              'No se puede editar el saldo de una tarjeta archivada.',
            );
          }

          const currentTotalDebt = preDetail!.card.totalDebt;
          const targetTotalDebt = roundCreditCardMoney(
            parsed.balanceAdjustment.targetTotalDebt,
            decimals,
          );
          const delta = roundCreditCardMoney(targetTotalDebt - currentTotalDebt, decimals);

          if (Math.abs(delta) >= CREDIT_CARD_BALANCE_TOLERANCE) {
            const openCycle =
              preDetail!.cycles.find((c) => c.derivedStatus === 'OPEN') ??
              preDetail!.cycles[preDetail!.cycles.length - 1];
            const closedStatements = (card.statements || []).filter((s) => s.closedAt !== null);
            const latestClosedClosingDate = closedStatements.reduce<string | null>(
              (max, s) => (!max || String(s.closingDate) > max ? String(s.closingDate) : max),
              null,
            );

            const hasExplicitDate = Boolean(parsed.balanceAdjustment.adjustmentDate);
            const adjustmentDate = parsed.balanceAdjustment.adjustmentDate || todayIso;

            if (
              hasExplicitDate &&
              latestClosedClosingDate &&
              adjustmentDate <= latestClosedClosingDate
            ) {
              throw new DomainValidationException(
                'No se puede registrar un ajuste de saldo en una fecha perteneciente a un extracto ya cerrado.',
              );
            }

            const isIncrease = delta > 0;
            const counterpartAcc = await this.resolveAdjustmentCounterpart(
              userId,
              parsed.balanceAdjustment.counterpartType,
              isIncrease,
              parsed.balanceAdjustment.counterpartAccountId,
            );

            const isNormalPayment =
              !isIncrease && parsed.balanceAdjustment.counterpartType === 'CASH_TRANSFER';

            const amountBase = roundCreditCardMoney(Math.abs(delta) * rateToBase, 4);
            const description =
              parsed.balanceAdjustment.note?.trim() ||
              (isNormalPayment
                ? `Pago tarjeta ${card.name} (${counterpartAcc.name})`
                : `[Tarjeta] Ajuste de saldo · ${card.name}`);

            const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
              accountingDate: adjustmentDate,
              description,
              debitAccountId: isIncrease ? counterpartAcc.id : card.liabilityAccountId,
              creditAccountId: isIncrease ? card.liabilityAccountId : counterpartAcc.id,
              amountBase,
              originModule: isNormalPayment ? 'MANUAL' : 'BALANCE_ADJUSTMENT',
              originEntityId: isNormalPayment ? null : card.id,
            });

            if (
              !hasExplicitDate &&
              latestClosedClosingDate &&
              adjustmentDate <= latestClosedClosingDate &&
              openCycle
            ) {
              await this.creditCardRepository.saveCycleOverride({
                creditCardId: card.id,
                transactionId: transaction.id!,
                targetStatementPeriod: openCycle.period,
              });
            }
          }
        }

        // 2. Update metadata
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

        // 3. Upsert openCycleDates without closing the statement
        if (parsed.openCycleDates) {
          if (card.status !== 'ACTIVE') {
            throw new DomainValidationException(
              'No se pueden editar fechas de una tarjeta archivada.',
            );
          }

          const openCycle =
            preDetail!.cycles.find((c) => c.derivedStatus === 'OPEN') ??
            preDetail!.cycles[preDetail!.cycles.length - 1];
          const closedStatements = (card.statements || []).filter((s) => s.closedAt !== null);
          const latestClosedClosingDate = closedStatements.reduce<string | null>(
            (max, s) => (!max || String(s.closingDate) > max ? String(s.closingDate) : max),
            null,
          );

          if (
            latestClosedClosingDate &&
            parsed.openCycleDates.closingDate <= latestClosedClosingDate
          ) {
            throw new DomainValidationException(
              'La fecha de cierre debe ser posterior al último extracto cerrado.',
            );
          }

          const existingSt = await this.creditCardRepository.findStatement(
            card.id,
            openCycle.period,
          );
          if (existingSt && existingSt.closedAt !== null) {
            throw new DomainValidationException(
              'Este extracto ya está cerrado. Editalo desde Ajustar extracto.',
            );
          }

          await this.creditCardRepository.saveStatement(
            existingSt
              ? {
                  ...existingSt,
                  closingDate: parsed.openCycleDates.closingDate,
                  dueDate: parsed.openCycleDates.dueDate,
                  closedAt: null,
                }
              : {
                  creditCardId: card.id,
                  statementPeriod: openCycle.period,
                  closingDate: parsed.openCycleDates.closingDate,
                  dueDate: parsed.openCycleDates.dueDate,
                  nextClosingDate: null,
                  nextDueDate: null,
                  minimumPayment: null,
                  closingChargesJson: [],
                  closingChargesTransactionId: null,
                  balanceAdjustmentMetaJson: null,
                  balanceAdjustmentTransactionId: null,
                  closedAt: null,
                  closedByCatchup: false,
                  needsReview: false,
                  lastClosedTotal: null,
                },
          );
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
