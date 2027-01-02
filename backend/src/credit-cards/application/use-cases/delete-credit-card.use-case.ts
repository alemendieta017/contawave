import { Injectable } from '@nestjs/common';
import { CreditCardReadService } from '../services/credit-card-read.service';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { collectInstallmentPostedTxIds } from '../helpers/credit-card-installment.helper';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';

@Injectable()
export class DeleteCreditCardUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly creditCardReadService: CreditCardReadService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    timezoneOffset?: number,
  ): Promise<{ success: true; action: 'DELETED' }> {
    await this.txManager.runInTransaction(
      async () => {
        const detail = await this.creditCardReadService.getCardDetail(userId, cardId, {
          timezoneOffset,
        });
        if (!detail.card.canDelete) {
          throw new DomainValidationException(
            detail.card.deleteBlockReason ||
              'No se puede eliminar una tarjeta que ya tiene compras o pagos registrados.',
          );
        }

        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        const plans = card.installmentPlans || [];
        const txIdsToDelete = new Set<string>();
        for (const p of plans) {
          if (p.purchaseTransactionId) txIdsToDelete.add(p.purchaseTransactionId);
          for (const inst of p.installments || []) {
            for (const txId of collectInstallmentPostedTxIds(inst)) {
              txIdsToDelete.add(txId);
            }
          }
        }
        if (card.openingTransactionId) txIdsToDelete.add(card.openingTransactionId);

        await this.creditCardRepository.deleteCardGraph(
          userId,
          card.id,
          card.liabilityAccountId,
          async () => {
            for (const txId of txIdsToDelete) {
              await this.systemAccountService.deleteTransactionWithBalances(userId, txId);
            }
          },
        );
      },
      { isolation: 'SERIALIZABLE' },
    );

    return { success: true, action: 'DELETED' };
  }
}
