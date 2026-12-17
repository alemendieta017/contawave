import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { CreditCardDetailResponse } from '@sistema-contable/shared';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class DeleteInstallmentPlanUseCase {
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
    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, { where: { id: cardId, userId } });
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

      await em.delete(CreditCardInstallmentEntity, { planId: plan.id });
      await em.delete(CreditCardInstallmentPlanEntity, { id: plan.id });

      for (const txId of txIdsToDelete) {
        await this.systemAccountService.deleteTransactionWithBalances(em, userId, txId);
      }

      if (affectedPeriods.size > 0) {
        const closedStatements = await em.find(CreditCardStatementEntity, {
          where: {
            creditCardId: card.id,
            statementPeriod: In(Array.from(affectedPeriods)),
          },
        });
        for (const st of closedStatements || []) {
          if (st.closedAt !== null && !st.needsReview) {
            st.needsReview = true;
            await em.save(CreditCardStatementEntity, st);
          }
        }
      }
    });

    return this.dataSource.transaction('READ COMMITTED', async (em) =>
      buildCreditCardDetail(em, userId, cardId, {
        timezoneOffset,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
