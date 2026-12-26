import { Injectable } from '@nestjs/common';
import { CreditCardDetailResponse } from '@sistema-contable/shared';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class ToggleArchiveCreditCardUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async archive(
    userId: string,
    cardId: string,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    await this.txManager.runInTransaction(
      async () => {
        const detail = await buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        });
        if (!detail.card.canArchive) {
          throw new DomainValidationException(
            detail.card.archiveBlockReason ||
              'No se puede archivar la tarjeta mientras tenga deuda o cuotas pendientes.',
          );
        }

        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        await this.creditCardRepository.saveCard({
          id: card.id,
          userId: card.userId,
          name: card.name,
          currencyId: card.currencyId,
          liabilityAccountId: card.liabilityAccountId,
          defaultClosingDay: card.defaultClosingDay,
          defaultDueDay: card.defaultDueDay,
          creditLimit: card.creditLimit,
          openingDate: card.openingDate,
          openingTransactionId: card.openingTransactionId,
          status: 'INACTIVE',
        });

        const liabilityAccount = await this.accountRepository.findById(
          card.liabilityAccountId,
          userId,
        );
        if (liabilityAccount) {
          liabilityAccount.status = 'INACTIVE';
          await this.accountRepository.save(liabilityAccount);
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

  async reactivate(
    userId: string,
    cardId: string,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        await this.creditCardRepository.saveCard({
          id: card.id,
          userId: card.userId,
          name: card.name,
          currencyId: card.currencyId,
          liabilityAccountId: card.liabilityAccountId,
          defaultClosingDay: card.defaultClosingDay,
          defaultDueDay: card.defaultDueDay,
          creditLimit: card.creditLimit,
          openingDate: card.openingDate,
          openingTransactionId: card.openingTransactionId,
          status: 'ACTIVE',
        });

        const liabilityAccount = await this.accountRepository.findById(
          card.liabilityAccountId,
          userId,
        );
        if (liabilityAccount) {
          liabilityAccount.status = 'ACTIVE';
          await this.accountRepository.save(liabilityAccount);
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
