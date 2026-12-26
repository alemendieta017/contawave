import { Injectable } from '@nestjs/common';
import { CreditCardDetailResponse, CreditCardsListResponse } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardDetail, buildCreditCardsList } from './credit-card-mapper';

@Injectable()
export class GetCreditCardsUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async list(userId: string, timezoneOffset?: number): Promise<CreditCardsListResponse> {
    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardsList(this.creditCardRepository, userId, {
          timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }

  async getById(
    userId: string,
    cardId: string,
    options?: { period?: string; timezoneOffset?: number },
  ): Promise<CreditCardDetailResponse> {
    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          requestedPeriod: options?.period,
          timezoneOffset: options?.timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
