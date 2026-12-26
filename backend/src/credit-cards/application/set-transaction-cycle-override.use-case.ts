import { Injectable } from '@nestjs/common';
import {
  addMonthsToPeriod,
  buildCreditCardCycleWindows,
  comparePeriods,
  CreditCardDetailResponse,
  resolvePeriodForDate,
  SetTransactionCycleOverrideRequest,
  SetTransactionCycleOverrideRequestSchema,
} from '@sistema-contable/shared';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../domain/credit-card-calculator';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class SetTransactionCycleOverrideUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    txId: string,
    dto: SetTransactionCycleOverrideRequest,
    options: { requestedPeriod?: string; timezoneOffset?: number } = {},
  ): Promise<CreditCardDetailResponse> {
    const parsed = SetTransactionCycleOverrideRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(options.timezoneOffset);

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        const tx = await this.creditCardRepository.findTransactionById(txId, userId);
        if (!tx) {
          throw new EntityNotFoundException('Transacción no encontrada');
        }

        const touchesCard = (tx.entries || []).some((e) => e.accountId === card.liabilityAccountId);
        if (!touchesCard) {
          throw new DomainValidationException('La transacción no pertenece a esta tarjeta');
        }

        if (tx.originModule !== 'MANUAL' || card.openingTransactionId === tx.id) {
          throw new DomainValidationException(
            'Solo compras en 1 pago, pagos y reintegros manuales pueden reasignarse de ciclo.',
          );
        }

        const statements = card.statements || [];
        const plans = card.installmentPlans || [];
        const isStructuralTx =
          statements.some(
            (st) =>
              st.closingChargesTransactionId === tx.id ||
              st.balanceAdjustmentTransactionId === tx.id,
          ) ||
          plans.some(
            (p) =>
              p.purchaseTransactionId === tx.id ||
              p.decayFeeTransactionId === tx.id ||
              p.refundTransactionId === tx.id ||
              (p.installments || []).some((i) => i.interestTransactionId === tx.id),
          );
        if (isStructuralTx) {
          throw new DomainValidationException(
            'Los movimientos estructurales del extracto o cuotas no pueden moverse de ciclo.',
          );
        }

        const persistedSnapshots = statements.map((st) => ({
          id: st.id,
          statementPeriod: st.statementPeriod,
          closingDate: String(st.closingDate),
          dueDate: String(st.dueDate),
          nextClosingDate: st.nextClosingDate ? String(st.nextClosingDate) : null,
          nextDueDate: st.nextDueDate ? String(st.nextDueDate) : null,
          minimumPayment: st.minimumPayment !== null ? Number(st.minimumPayment) : null,
          closingCharges: Array.isArray(st.closingChargesJson) ? st.closingChargesJson : [],
          closingChargesTransactionId: st.closingChargesTransactionId || null,
          balanceAdjustmentTransactionId: st.balanceAdjustmentTransactionId || null,
          balanceAdjustmentAmount: 0,
          balanceAdjustmentMeta: st.balanceAdjustmentMetaJson || null,
          closedAt: st.closedAt ? new Date(st.closedAt).toISOString() : null,
          closedByCatchup: Boolean(st.closedByCatchup),
          needsReview: Boolean(st.needsReview),
          lastClosedTotal: st.lastClosedTotal !== null ? Number(st.lastClosedTotal) : null,
        }));

        const windows = buildCreditCardCycleWindows({
          openingDate: String(card.openingDate),
          defaultClosingDay: card.defaultClosingDay,
          defaultDueDay: card.defaultDueDay,
          todayIso,
          persistedStatements: persistedSnapshots,
          earliestMovementDate: tx.accountingDate,
          latestRequiredPeriod: parsed.targetStatementPeriod,
        });

        const naturalPeriod = resolvePeriodForDate(tx.accountingDate, windows);
        const nextAfterNatural = addMonthsToPeriod(naturalPeriod, 1);

        const existingOverride = await this.creditCardRepository.findCycleOverride(card.id, tx.id);
        const oldEffectivePeriod = existingOverride?.targetStatementPeriod || naturalPeriod;

        let newEffectivePeriod: string;
        if (
          parsed.targetStatementPeriod === null ||
          parsed.targetStatementPeriod === naturalPeriod
        ) {
          if (existingOverride) {
            await this.creditCardRepository.deleteCycleOverride(existingOverride.id);
          }
          newEffectivePeriod = naturalPeriod;
        } else {
          if (parsed.targetStatementPeriod !== nextAfterNatural) {
            throw new DomainValidationException(
              'Un movimiento solo puede pasarse al ciclo siguiente inmediato o devolverse a su ciclo original.',
            );
          }
          if (existingOverride) {
            await this.creditCardRepository.saveCycleOverride({
              ...existingOverride,
              targetStatementPeriod: nextAfterNatural,
            });
          } else {
            await this.creditCardRepository.saveCycleOverride({
              creditCardId: card.id,
              transactionId: tx.id,
              targetStatementPeriod: nextAfterNatural,
            });
          }
          newEffectivePeriod = nextAfterNatural;
        }

        if (oldEffectivePeriod !== newEffectivePeriod) {
          const earliestChanged =
            comparePeriods(oldEffectivePeriod, newEffectivePeriod) <= 0
              ? oldEffectivePeriod
              : newEffectivePeriod;
          const closedToReview = statements.filter(
            (st) =>
              st.closedAt !== null &&
              !st.needsReview &&
              comparePeriods(st.statementPeriod, earliestChanged) >= 0 &&
              st.statementPeriod !== options.requestedPeriod,
          );
          if (closedToReview.length > 0) {
            for (const st of closedToReview) {
              st.needsReview = true;
            }
            await this.creditCardRepository.saveStatements(closedToReview);
          }
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          requestedPeriod: options.requestedPeriod,
          timezoneOffset: options.timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'SERIALIZABLE' },
    );
  }
}
