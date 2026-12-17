import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardDetailResponse,
} from '@sistema-contable/shared';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class UndoInstallmentPlanTerminationUseCase {
  constructor(
    private readonly dataSource: DataSource,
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

    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['statements'],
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
      if (
        (plan.status !== 'DECAYED' && plan.status !== 'REFUNDED') ||
        !plan.terminationSnapshotJson
      ) {
        throw new BadRequestException('Este plan no tiene una terminación reversible.');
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
        await em.save(CreditCardInstallmentEntity, toRestore);
      }

      plan.status = 'ACTIVE';
      plan.terminatedAtDate = null;
      plan.terminatedStatementPeriod = null;
      plan.acceleratedCapitalAmount = null;
      plan.refundedBilledCapital = null;
      plan.decayFeeTransactionId = null;
      plan.refundTransactionId = null;
      plan.terminationSnapshotJson = null;
      await em.save(CreditCardInstallmentPlanEntity, plan);

      if (decayFeeTxId) {
        await this.systemAccountService.deleteTransactionWithBalances(em, userId, decayFeeTxId);
      }
      if (refundTxId) {
        await this.systemAccountService.deleteTransactionWithBalances(em, userId, refundTxId);
      }

      if (terminatedPeriod) {
        const recomputed = await buildCreditCardDetail(em, userId, cardId, {
          requestedPeriod: terminatedPeriod,
          timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        });
        const cycleByPeriod = new Map(recomputed.cycles.map((c) => [c.period, c]));
        const statementsToSave: CreditCardStatementEntity[] = [];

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
          await em.save(CreditCardStatementEntity, statementsToSave);
        }
      }
    });

    return this.dataSource.transaction('SERIALIZABLE', async (em) =>
      buildCreditCardDetail(em, userId, cardId, {
        requestedPeriod: terminatedPeriod,
        timezoneOffset,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
