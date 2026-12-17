import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreditCardPaymentPlanResponse } from '@sistema-contable/shared';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardPaymentPlanForCard } from './credit-card-payment-plan-builder';

@Injectable()
export class GetCreditCardPaymentPlanUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    options: { monthsCount?: number; timezoneOffset?: number; referenceDate?: string } = {},
  ): Promise<CreditCardPaymentPlanResponse> {
    return this.dataSource.transaction('SERIALIZABLE', async (em) =>
      buildCreditCardPaymentPlanForCard(em, userId, cardId, {
        ...options,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
