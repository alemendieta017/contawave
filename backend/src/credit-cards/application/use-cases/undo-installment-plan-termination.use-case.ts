import { Injectable } from '@nestjs/common';
import { CreditCardDetailResponse } from '@sistema-contable/shared';
import { CreditCardReadService } from '../services/credit-card-read.service';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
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
}
