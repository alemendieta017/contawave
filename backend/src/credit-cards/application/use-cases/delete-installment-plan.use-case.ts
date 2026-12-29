import { Injectable } from '@nestjs/common';
import { CreditCardDetailResponse } from '@sistema-contable/shared';
import { CreditCardReadService } from '../services/credit-card-read.service';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';

@Injectable()
export class DeleteInstallmentPlanUseCase {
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

        const { txIdsToDelete, affectedPeriods } = collectPlanReferences(plan);

        await this.creditCardRepository.deleteInstallmentsByPlan(plan.id);
        await this.creditCardRepository.deleteInstallmentPlan(plan.id);

        for (const txId of txIdsToDelete) {
          await this.systemAccountService.deleteTransactionWithBalances(userId, txId);
        }

        await this.flagAffectedClosedStatements(card.id, affectedPeriods);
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

  private async flagAffectedClosedStatements(
    cardId: string,
    affectedPeriods: Set<string>,
  ): Promise<void> {
    if (affectedPeriods.size === 0) return;
    const closedStatements = await this.creditCardRepository.findStatementsByPeriods(
      cardId,
      Array.from(affectedPeriods),
    );
    const toFlag = (closedStatements || []).filter((st) => st.closedAt !== null && !st.needsReview);
    if (toFlag.length > 0) {
      for (const st of toFlag) {
        st.needsReview = true;
      }
      await this.creditCardRepository.saveStatements(toFlag);
    }
  }
}

function collectPlanReferences(plan: {
  purchaseTransactionId?: string | null;
  decayFeeTransactionId?: string | null;
  refundTransactionId?: string | null;
  terminatedStatementPeriod?: string | null;
  installments?: Array<{ targetStatementPeriod: string; interestTransactionId?: string | null }>;
}): { txIdsToDelete: Set<string>; affectedPeriods: Set<string> } {
  const txIdsToDelete = new Set<string>();
  if (plan.purchaseTransactionId) txIdsToDelete.add(plan.purchaseTransactionId);
  if (plan.decayFeeTransactionId) txIdsToDelete.add(plan.decayFeeTransactionId);
  if (plan.refundTransactionId) txIdsToDelete.add(plan.refundTransactionId);
  const affectedPeriods = new Set<string>();
  if (plan.terminatedStatementPeriod) {
    affectedPeriods.add(plan.terminatedStatementPeriod);
  }
  for (const inst of plan.installments || []) {
    affectedPeriods.add(inst.targetStatementPeriod);
    if (inst.interestTransactionId) {
      txIdsToDelete.add(inst.interestTransactionId);
    }
  }
  return { txIdsToDelete, affectedPeriods };
}
