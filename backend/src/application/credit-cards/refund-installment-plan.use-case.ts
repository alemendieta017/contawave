import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  buildCreditCardCycleWindows,
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardDetailResponse,
  RefundInstallmentPlanRequest,
  RefundInstallmentPlanRequestSchema,
  resolvePeriodForDate,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { resolveTodayIso } from '../../domain/credit-cards/credit-card-calculator';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { isControlAccount } from '../ledger/transaction-guards';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class RefundInstallmentPlanUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    planId: string,
    dto: RefundInstallmentPlanRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = RefundInstallmentPlanRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    let targetPeriod = parsed.refundDate.substring(0, 7);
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
        throw new BadRequestException('Solo se puede anular o devolver un plan activo.');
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
        earliestMovementDate: parsed.refundDate,
      });

      targetPeriod = resolvePeriodForDate(parsed.refundDate, windows);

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

      const counterpartAccId = parsed.counterpartAccountId || plan.categoryAccountId;
      const counterpartAcc = await em.findOne(AccountEntity, {
        where: { id: counterpartAccId, userId },
      });
      if (!counterpartAcc || counterpartAcc.status !== 'ACTIVE' || counterpartAcc.isCashOrBank) {
        throw new BadRequestException('La contrapartida debe ser una cuenta no líquida activa.');
      }
      if (isControlAccount(counterpartAcc) && counterpartAcc.systemRole !== 'CAPITAL') {
        throw new BadRequestException('La cuenta contrapartida seleccionada no es válida.');
      }

      plan.terminationSnapshotJson = {
        affectedInstallments: futureInstallments.map((i) => ({
          id: i.id,
          installmentNumber: i.installmentNumber,
          previousStatus: 'SCHEDULED' as const,
        })),
      };

      const totalCapitalBase = roundCreditCardMoney(Number(plan.totalCapital) * rateToBase, 4);
      const { transaction } = await this.systemAccountService.postDoubleEntry(em, userId, {
        accountingDate: parsed.refundDate,
        description: `[Tarjeta] Devolución / Anulación · ${plan.description}`,
        debitAccountId: card.liabilityAccountId,
        creditAccountId: counterpartAcc.id,
        amountBase: totalCapitalBase,
        originModule: 'CREDIT_CARD',
        originEntityId: card.id,
      });

      if (futureInstallments.length > 0) {
        for (const inst of futureInstallments) {
          if (inst.interestTransactionId) {
            await this.systemAccountService.deleteTransactionWithBalances(
              em,
              userId,
              inst.interestTransactionId,
            );
            inst.interestTransactionId = null;
          }
          inst.status = 'CANCELLED';
        }
        await em.save(CreditCardInstallmentEntity, futureInstallments);
      }

      plan.status = 'REFUNDED';
      plan.terminatedAtDate = parsed.refundDate;
      plan.terminatedStatementPeriod = targetPeriod;
      plan.acceleratedCapitalAmount = null;
      plan.refundedBilledCapital = billedCapital;
      plan.decayFeeTransactionId = null;
      plan.refundTransactionId = transaction.id;
      await em.save(CreditCardInstallmentPlanEntity, plan);

      const closedAffected = statements.filter((st) => {
        if (st.closedAt === null || st.needsReview) return false;
        const touchesBilledPeriod =
          billedCapital > CREDIT_CARD_BALANCE_TOLERANCE &&
          comparePeriods(st.statementPeriod, targetPeriod) >= 0;
        const touchesCancelledInstallment = futureInstallments.some(
          (fi) => comparePeriods(st.statementPeriod, fi.targetStatementPeriod) >= 0,
        );
        return touchesBilledPeriod || touchesCancelledInstallment;
      });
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
