import { Injectable } from '@nestjs/common';
import { CreditCardPaymentPlanResponse } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { buildCreditCardPaymentPlanForCard } from '../helpers/credit-card-payment-plan-builder.helper';
import { CreditCardBudgetQueryPort } from '../ports/credit-card-budget-query.port';

@Injectable()
export class GetCreditCardPaymentPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly budgetQuery: CreditCardBudgetQueryPort,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    options: { monthsCount?: number; timezoneOffset?: number; referenceDate?: string } = {},
  ): Promise<CreditCardPaymentPlanResponse> {
    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardPaymentPlanForCard(
          this.creditCardRepository,
          this.budgetQuery,
          userId,
          cardId,
          {
            ...options,
            userCurrencyService: this.userCurrencyService,
          },
        ),
      { isolation: 'SERIALIZABLE' },
    );
  }
}
