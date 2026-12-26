import { Injectable } from '@nestjs/common';
import {
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardDetailResponse,
} from '@sistema-contable/shared';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { CreditCardStatement } from '../domain/credit-card.model';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class UndoInstallmentPlanTerminationUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    planId: string,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    let terminatedPeriod: string | undefined;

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
        if (
          (plan.status !== 'DECAYED' && plan.status !== 'REFUNDED') ||
          !plan.terminationSnapshotJson
        ) {
          throw new DomainValidationException('Este plan no tiene una terminación reversible.');
        }

        terminatedPeriod = plan.terminatedStatementPeriod || undefined;
        const wasDecayed = plan.status === 'DECAYED';
        const hadBilledRefundCredit =
          Number(plan.refundedBilledCapital || 0) > CREDIT_CARD_BALANCE_TOLERANCE;
        const decayFeeTxId = plan.decayFeeTransactionId;
        const refundTxId = plan.refundTransactionId;

        const snapshotIds = new Set(
          (plan.terminationSnapshotJson.affectedInstallments || []).map((item) => item.id),
        );
        const toRestore = (plan.installments || []).filter((inst) => snapshotIds.has(inst.id));
        for (const inst of toRestore) {
          inst.status = 'SCHEDULED';
        }
        if (toRestore.length > 0) {
          await this.creditCardRepository.saveInstallments(toRestore);
        }

        await this.creditCardRepository.saveInstallmentPlan({
          ...plan,
          status: 'ACTIVE',
          terminatedAtDate: null,
          terminatedStatementPeriod: null,
          acceleratedCapitalAmount: null,
          refundedBilledCapital: null,
          decayFeeTransactionId: null,
          refundTransactionId: null,
          terminationSnapshotJson: null,
        });

        if (decayFeeTxId) {
          await this.systemAccountService.deleteTransactionWithBalances(userId, decayFeeTxId);
        }
        if (refundTxId) {
          await this.systemAccountService.deleteTransactionWithBalances(userId, refundTxId);
        }

        if (terminatedPeriod) {
          const recomputed = await buildCreditCardDetail(
            this.creditCardRepository,
            userId,
            cardId,
            {
              requestedPeriod: terminatedPeriod,
              timezoneOffset,
              userCurrencyService: this.userCurrencyService,
            },
          );
          const cycleByPeriod = new Map(recomputed.cycles.map((c) => [c.period, c]));
          const statementsToSave: CreditCardStatement[] = [];

          for (const st of card.statements || []) {
            if (st.closedAt === null) continue;
            const impactedByUndo =
              ((wasDecayed || hadBilledRefundCredit) &&
                comparePeriods(st.statementPeriod, terminatedPeriod!) >= 0) ||
              toRestore.some(
                (inst) => comparePeriods(st.statementPeriod, inst.targetStatementPeriod) >= 0,
              );
            if (!impactedByUndo) continue;

            const cycle = cycleByPeriod.get(st.statementPeriod);
            if (st.lastClosedTotal !== null && cycle) {
              const diff = Math.abs(cycle.totalStatement - Number(st.lastClosedTotal));
              const nextNeedsReview = diff >= CREDIT_CARD_BALANCE_TOLERANCE;
              if (Boolean(st.needsReview) !== nextNeedsReview) {
                st.needsReview = nextNeedsReview;
                statementsToSave.push(st);
              }
            } else if (!st.needsReview) {
              st.needsReview = true;
              statementsToSave.push(st);
            }
          }

          if (statementsToSave.length > 0) {
            await this.creditCardRepository.saveStatements(statementsToSave);
          }
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          requestedPeriod: terminatedPeriod,
          timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'SERIALIZABLE' },
    );
  }
}
