import { Injectable } from '@nestjs/common';
import { CreditCardDetailResponse, CreditCardsListResponse } from '@sistema-contable/shared';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { CreditCardReadService } from '../services/credit-card-read.service';

@Injectable()
export class GetCreditCardsUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardReadService: CreditCardReadService,
  ) {}

  async list(userId: string, timezoneOffset?: number): Promise<CreditCardsListResponse> {
    return this.txManager.runInTransaction(
      async () => this.creditCardReadService.getCardsList(userId, { timezoneOffset }),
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
        this.creditCardReadService.getCardDetail(userId, cardId, {
          requestedPeriod: options?.period,
          timezoneOffset: options?.timezoneOffset,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
