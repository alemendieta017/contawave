import { Injectable } from '@nestjs/common';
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
export class RefundInstallmentPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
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

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        const plan = await this.creditCardRepository.findInstallmentPlan(planId, card.id);
        if (!plan) {
          throw new EntityNotFoundException('Plan de cuotas no encontrado');
        }
        if (plan.status !== 'ACTIVE') {
          throw new DomainValidationException('Solo se puede anular o devolver un plan activo.');
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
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
        const counterpartAcc = await this.accountRepository.findById(counterpartAccId, userId);
        if (
          !counterpartAcc ||
          !counterpartAcc.id ||
          counterpartAcc.status !== 'ACTIVE' ||
          counterpartAcc.isCashOrBank
        ) {
          throw new DomainValidationException(
            'La contrapartida debe ser una cuenta no líquida activa.',
          );
        }
        if (isControlAccount(counterpartAcc) && counterpartAcc.systemRole !== 'CAPITAL') {
          throw new DomainValidationException('La cuenta contrapartida seleccionada no es válida.');
        }

        plan.terminationSnapshotJson = {
          affectedInstallments: futureInstallments.map((i) => ({
            id: i.id,
            installmentNumber: i.installmentNumber,
            previousStatus: 'SCHEDULED' as const,
          })),
        };

        const totalCapitalBase = roundCreditCardMoney(Number(plan.totalCapital) * rateToBase, 4);
        const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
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
                userId,
                inst.interestTransactionId,
              );
              inst.interestTransactionId = null;
            }
            inst.status = 'CANCELLED';
          }
          await this.creditCardRepository.saveInstallments(futureInstallments);
        }

        await this.creditCardRepository.saveInstallmentPlan({
          ...plan,
          status: 'REFUNDED',
          terminatedAtDate: parsed.refundDate,
          terminatedStatementPeriod: targetPeriod,
          acceleratedCapitalAmount: null,
          refundedBilledCapital: billedCapital,
          decayFeeTransactionId: null,
          refundTransactionId: transaction.id!,
        });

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
          await this.creditCardRepository.saveStatements(closedAffected);
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          requestedPeriod: targetPeriod,
          timezoneOffset,
          rateToBase: resolvedRateToBase,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'SERIALIZABLE' },
    );
  }
}
