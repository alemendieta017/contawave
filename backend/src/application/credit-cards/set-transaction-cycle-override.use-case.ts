import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  addMonthsToPeriod,
  buildCreditCardCycleWindows,
  comparePeriods,
  CreditCardDetailResponse,
  resolvePeriodForDate,
  SetTransactionCycleOverrideRequest,
  SetTransactionCycleOverrideRequestSchema,
} from '@sistema-contable/shared';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { CreditCardTransactionCycleOverrideEntity } from '../../infrastructure/database/entities/credit-card-transaction-cycle-override.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { resolveTodayIso } from '../../domain/credit-cards/credit-card-calculator';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class SetTransactionCycleOverrideUseCase {
  constructor(
    private readonly dataSource: DataSource,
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

    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['statements', 'installmentPlans', 'installmentPlans.installments'],
      });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }

      const tx = await em.findOne(TransactionEntity, {
        where: { id: txId, userId },
        relations: ['entries'],
      });
      if (!tx) {
        throw new NotFoundException('Transacción no encontrada');
      }

      const touchesCard = (tx.entries || []).some((e) => e.accountId === card.liabilityAccountId);
      if (!touchesCard) {
        throw new BadRequestException('La transacción no pertenece a esta tarjeta');
      }

      if (tx.originModule !== 'MANUAL' || card.openingTransactionId === tx.id) {
        throw new BadRequestException(
          'Solo compras en 1 pago, pagos y reintegros manuales pueden reasignarse de ciclo.',
        );
      }

      const statements = card.statements || [];
      const plans = card.installmentPlans || [];
      const isStructuralTx =
        statements.some(
          (st) =>
            st.closingChargesTransactionId === tx.id || st.balanceAdjustmentTransactionId === tx.id,
        ) ||
        plans.some(
          (p) =>
            p.purchaseTransactionId === tx.id ||
            p.decayFeeTransactionId === tx.id ||
            p.refundTransactionId === tx.id ||
            (p.installments || []).some((i) => i.interestTransactionId === tx.id),
        );
      if (isStructuralTx) {
        throw new BadRequestException(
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

      const existingOverride = await em.findOne(CreditCardTransactionCycleOverrideEntity, {
        where: { creditCardId: card.id, transactionId: tx.id },
      });
      const oldEffectivePeriod = existingOverride?.targetStatementPeriod || naturalPeriod;

      let newEffectivePeriod: string;
      if (parsed.targetStatementPeriod === null || parsed.targetStatementPeriod === naturalPeriod) {
        if (existingOverride) {
          await em.delete(CreditCardTransactionCycleOverrideEntity, { id: existingOverride.id });
        }
        newEffectivePeriod = naturalPeriod;
      } else {
        if (parsed.targetStatementPeriod !== nextAfterNatural) {
          throw new BadRequestException(
            'Un movimiento solo puede pasarse al ciclo siguiente inmediato o devolverse a su ciclo original.',
          );
        }
        if (existingOverride) {
          existingOverride.targetStatementPeriod = nextAfterNatural;
          await em.save(CreditCardTransactionCycleOverrideEntity, existingOverride);
        } else {
          await em.save(
            CreditCardTransactionCycleOverrideEntity,
            em.create(CreditCardTransactionCycleOverrideEntity, {
              creditCardId: card.id,
              transactionId: tx.id,
              targetStatementPeriod: nextAfterNatural,
            }),
          );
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
          await em.save(CreditCardStatementEntity, closedToReview);
        }
      }
    });

    return this.dataSource.transaction('SERIALIZABLE', async (em) =>
      buildCreditCardDetail(em, userId, cardId, {
        requestedPeriod: options.requestedPeriod,
        timezoneOffset: options.timezoneOffset,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
