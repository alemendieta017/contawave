import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { AccountPeriodBalanceEntity } from '../../infrastructure/database/entities/account-period-balance.entity';
import { BudgetItemEntity } from '../../infrastructure/database/entities/budget-item.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { CreditCardTransactionCycleOverrideEntity } from '../../infrastructure/database/entities/credit-card-transaction-cycle-override.entity';
import { CreditCardPaymentPlanEntity } from '../../infrastructure/database/entities/credit-card-payment-plan.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class DeleteCreditCardUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    timezoneOffset?: number,
  ): Promise<{ success: true; action: 'DELETED' }> {
    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const detail = await buildCreditCardDetail(em, userId, cardId, {
        timezoneOffset,
        userCurrencyService: this.userCurrencyService,
      });
      if (!detail.card.canDelete) {
        throw new BadRequestException(
          detail.card.deleteBlockReason ||
            'No se puede eliminar físicamente una tarjeta con movimientos o extractos cerrados.',
        );
      }

      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['installmentPlans'],
      });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }

      const plans = card.installmentPlans || [];
      const planTxIds = plans.map((p) => p.purchaseTransactionId).filter(Boolean);
      const planIds = plans.map((p) => p.id);

      if (planIds.length > 0) {
        await em
          .createQueryBuilder()
          .delete()
          .from(CreditCardInstallmentEntity)
          .where('plan_id IN (:...planIds)', { planIds })
          .execute();
        await em.delete(CreditCardInstallmentPlanEntity, { creditCardId: card.id });
      }

      await em.delete(CreditCardPaymentPlanEntity, { creditCardId: card.id });
      await em.delete(CreditCardTransactionCycleOverrideEntity, { creditCardId: card.id });
      await em.delete(CreditCardStatementEntity, { creditCardId: card.id });

      const openingTxId = card.openingTransactionId;
      const liabilityAccountId = card.liabilityAccountId;

      await em.delete(CreditCardEntity, { id: card.id });

      for (const txId of planTxIds) {
        await this.systemAccountService.deleteTransactionWithBalances(em, userId, txId);
      }
      if (openingTxId) {
        await this.systemAccountService.deleteTransactionWithBalances(em, userId, openingTxId);
      }

      await em.delete(AccountPeriodBalanceEntity, { accountId: liabilityAccountId });
      await em.delete(BudgetItemEntity, { accountId: liabilityAccountId });
      await em.delete(AccountEntity, { id: liabilityAccountId, userId });
    });

    return { success: true, action: 'DELETED' };
  }
}
