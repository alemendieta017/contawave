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

        const txIdsToDelete = collectPlanReferences(plan);

        await this.creditCardRepository.deleteInstallmentsByPlan(plan.id);
        await this.creditCardRepository.deleteInstallmentPlan(plan.id);

        for (const txId of txIdsToDelete) {
          await this.systemAccountService.deleteTransactionWithBalances(userId, txId);
        }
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
}

import { collectInstallmentPostedTxIds } from '../helpers/credit-card-installment.helper';

function collectPlanReferences(plan: {
  purchaseTransactionId?: string | null;
  decayFeeTransactionId?: string | null;
  refundTransactionId?: string | null;
  installments?: Array<{
    interestTransactionId?: string | null;
    chargesTransactionIdsJson?: Record<string, string> | null;
  }>;
}): Set<string> {
  const txIdsToDelete = new Set<string>();
  if (plan.purchaseTransactionId) txIdsToDelete.add(plan.purchaseTransactionId);
  if (plan.decayFeeTransactionId) txIdsToDelete.add(plan.decayFeeTransactionId);
  if (plan.refundTransactionId) txIdsToDelete.add(plan.refundTransactionId);
  for (const inst of plan.installments || []) {
    for (const txId of collectInstallmentPostedTxIds(inst)) {
      txIdsToDelete.add(txId);
    }
  }
  return txIdsToDelete;
}
