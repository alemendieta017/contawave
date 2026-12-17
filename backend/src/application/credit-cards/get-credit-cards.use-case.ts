import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreditCardDetailResponse, CreditCardsListResponse } from '@sistema-contable/shared';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardDetail, buildCreditCardsList } from './credit-card-mapper';

@Injectable()
export class GetCreditCardsUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async list(userId: string, timezoneOffset?: number): Promise<CreditCardsListResponse> {
    return this.dataSource.transaction('READ COMMITTED', async (em) =>
      buildCreditCardsList(em, userId, {
        timezoneOffset,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }

  async getById(
    userId: string,
    cardId: string,
    options?: { period?: string; timezoneOffset?: number },
  ): Promise<CreditCardDetailResponse> {
    return this.dataSource.transaction('READ COMMITTED', async (em) =>
      buildCreditCardDetail(em, userId, cardId, {
        requestedPeriod: options?.period,
        timezoneOffset: options?.timezoneOffset,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
