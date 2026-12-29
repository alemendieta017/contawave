import { Injectable } from '@nestjs/common';
import {
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardDetailResponse,
} from '@sistema-contable/shared';
import { CreditCardReadService } from '../services/credit-card-read.service';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { CreditCardStatement } from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';

@Injectable()
export class UndoInstallmentPlanTerminationUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly creditCardReadService: CreditCardReadService,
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
          await this.reconcileClosedStatementsAfterUndo(
            userId,
            cardId,
            card.statements || [],
            terminatedPeriod,
            wasDecayed || hadBilledRefundCredit,
            toRestore,
            timezoneOffset,
          );
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        this.creditCardReadService.getCardDetail(userId, cardId, {
          requestedPeriod: terminatedPeriod,
          timezoneOffset,
        }),
      { isolation: 'SERIALIZABLE' },
    );
  }

  private async reconcileClosedStatementsAfterUndo(
    userId: string,
    cardId: string,
    statements: CreditCardStatement[],
    terminatedPeriod: string,
    hasPeriodWideImpact: boolean,
    toRestore: Array<{ targetStatementPeriod: string }>,
    timezoneOffset?: number,
  ): Promise<void> {
    const recomputed = await this.creditCardReadService.getCardDetail(userId, cardId, {
      requestedPeriod: terminatedPeriod,
      timezoneOffset,
    });
    const cycleByPeriod = new Map(recomputed.cycles.map((c) => [c.period, c]));
    const statementsToSave = findStatementsNeedingUpdate(
      statements,
      cycleByPeriod,
      terminatedPeriod,
      hasPeriodWideImpact,
      toRestore,
    );

    if (statementsToSave.length > 0) {
      await this.creditCardRepository.saveStatements(statementsToSave);
    }
  }
}

function findStatementsNeedingUpdate(
  statements: CreditCardStatement[],
  cycleByPeriod: Map<string, { totalStatement: number }>,
  terminatedPeriod: string,
  hasPeriodWideImpact: boolean,
  toRestore: Array<{ targetStatementPeriod: string }>,
): CreditCardStatement[] {
  const statementsToSave: CreditCardStatement[] = [];
  for (const st of statements) {
    if (st.closedAt === null) continue;
    const impactedByUndo =
      (hasPeriodWideImpact && comparePeriods(st.statementPeriod, terminatedPeriod) >= 0) ||
      toRestore.some((inst) => comparePeriods(st.statementPeriod, inst.targetStatementPeriod) >= 0);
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
  return statementsToSave;
}
