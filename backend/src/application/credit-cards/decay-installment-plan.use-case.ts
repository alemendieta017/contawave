import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  buildCreditCardCycleWindows,
  comparePeriods,
  CreditCardDetailResponse,
  DecayInstallmentPlanRequest,
  DecayInstallmentPlanRequestSchema,
  resolvePeriodForDate,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import {
  getOrCreateDefaultInterestExpenseAccount,
  resolveTodayIso,
} from '../../domain/credit-cards/credit-card-calculator';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { isControlAccount } from '../ledger/transaction-guards';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class DecayInstallmentPlanUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    planId: string,
    dto: DecayInstallmentPlanRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = DecayInstallmentPlanRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    let targetPeriod = parsed.decayDate.substring(0, 7);
    let resolvedRateToBase = 1;

    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['currency', 'statements'],
      });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }

      const plan = await em.findOne(CreditCardInstallmentPlanEntity, {
        where: { id: planId, creditCardId: card.id },
        relations: ['installments'],
      });
      if (!plan) {
        throw new NotFoundException('Plan de cuotas no encontrado');
      }
      if (plan.status !== 'ACTIVE') {
        throw new BadRequestException('Solo se puede aplicar decaimiento a un plan activo.');
      }

      const decimals = card.currency?.decimalPlaces ?? 0;
      const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId, em);
      resolvedRateToBase = rateToBase;

      const statements = card.statements || [];
      const windows = buildCreditCardCycleWindows({
        openingDate: String(card.openingDate),
        defaultClosingDay: card.defaultClosingDay,
        defaultDueDay: card.defaultDueDay,
        todayIso,
        persistedStatements: statements.map((st) => ({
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
        })),
        earliestMovementDate: parsed.decayDate,
      });

      targetPeriod = resolvePeriodForDate(parsed.decayDate, windows);

      const futureInstallments = (plan.installments || []).filter(
        (i) =>
          i.status === 'SCHEDULED' && comparePeriods(i.targetStatementPeriod, targetPeriod) > 0,
      );
      if (futureInstallments.length === 0) {
        throw new BadRequestException(
          'No existen cuotas futuras posteriores al período seleccionado para acelerar.',
        );
      }

      const acceleratedCapital = roundCreditCardMoney(
        futureInstallments.reduce((sum, i) => sum + Number(i.principalAmount), 0),
        decimals,
      );

      plan.terminationSnapshotJson = {
        affectedInstallments: futureInstallments.map((i) => ({
          id: i.id,
          installmentNumber: i.installmentNumber,
          previousStatus: 'SCHEDULED' as const,
        })),
      };

      for (const inst of futureInstallments) {
        if (inst.interestTransactionId) {
          await this.systemAccountService.deleteTransactionWithBalances(
            em,
            userId,
            inst.interestTransactionId,
          );
          inst.interestTransactionId = null;
        }
        inst.status = 'ACCELERATED';
      }
      await em.save(CreditCardInstallmentEntity, futureInstallments);

      let decayFeeTxId: string | null = null;
      const decayFee = roundCreditCardMoney(parsed.decayFee ?? 0, decimals);
      if (decayFee > 0) {
        let feeAccount: AccountEntity | null = null;
        if (parsed.feeExpenseAccountId) {
          feeAccount = await em.findOne(AccountEntity, {
            where: { id: parsed.feeExpenseAccountId, userId },
          });
          if (
            !feeAccount ||
            feeAccount.status !== 'ACTIVE' ||
            feeAccount.type !== 'EXPENSE' ||
            isControlAccount(feeAccount)
          ) {
            throw new BadRequestException(
              'La categoría de comisión debe ser una cuenta de Gasto activa.',
            );
          }
        } else {
          const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId, em);
          feeAccount = await getOrCreateDefaultInterestExpenseAccount(
            em,
            userId,
            userBaseCurrency.id,
          );
        }

        const { transaction } = await this.systemAccountService.postDoubleEntry(em, userId, {
          accountingDate: parsed.decayDate,
          description: `[Tarjeta] Comisión decaimiento · ${plan.description}`,
          debitAccountId: feeAccount.id,
          creditAccountId: card.liabilityAccountId,
          amountBase: roundCreditCardMoney(decayFee * rateToBase, 4),
          originModule: 'CREDIT_CARD',
          originEntityId: card.id,
        });
        decayFeeTxId = transaction.id;
      }

      plan.status = 'DECAYED';
      plan.terminatedAtDate = parsed.decayDate;
      plan.terminatedStatementPeriod = targetPeriod;
      plan.acceleratedCapitalAmount = acceleratedCapital;
      plan.refundedBilledCapital = null;
      plan.decayFeeTransactionId = decayFeeTxId;
      plan.refundTransactionId = null;
      await em.save(CreditCardInstallmentPlanEntity, plan);

      const closedAffected = statements.filter(
        (st) =>
          st.closedAt !== null &&
          !st.needsReview &&
          comparePeriods(st.statementPeriod, targetPeriod) >= 0,
      );
      if (closedAffected.length > 0) {
        for (const st of closedAffected) {
          st.needsReview = true;
        }
        await em.save(CreditCardStatementEntity, closedAffected);
      }
    });

    return this.dataSource.transaction('SERIALIZABLE', async (em) =>
      buildCreditCardDetail(em, userId, cardId, {
        requestedPeriod: targetPeriod,
        timezoneOffset,
        rateToBase: resolvedRateToBase,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
