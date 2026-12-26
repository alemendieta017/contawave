import { Injectable } from '@nestjs/common';
import { CreditCardDetailResponse } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class DeleteInstallmentPlanUseCase {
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

        await this.creditCardRepository.deleteInstallmentsByPlan(plan.id);
        await this.creditCardRepository.deleteInstallmentPlan(plan.id);

        for (const txId of txIdsToDelete) {
          await this.systemAccountService.deleteTransactionWithBalances(userId, txId);
        }

        if (affectedPeriods.size > 0) {
          const closedStatements = await this.creditCardRepository.findStatementsByPeriods(
            card.id,
            Array.from(affectedPeriods),
          );
          const toFlag = (closedStatements || []).filter(
            (st) => st.closedAt !== null && !st.needsReview,
          );
          if (toFlag.length > 0) {
            for (const st of toFlag) {
              st.needsReview = true;
            }
            await this.creditCardRepository.saveStatements(toFlag);
          }
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
