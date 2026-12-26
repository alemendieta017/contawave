import { Injectable } from '@nestjs/common';
import {
  CreditCardDetailResponse,
  roundCreditCardMoney,
  UpdateCreditCardRequest,
  UpdateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class UpdateCreditCardUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    dto: UpdateCreditCardRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = UpdateCreditCardRequestSchema.parse(dto);

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        const decimals = card.currency?.decimalPlaces ?? 0;

        if (parsed.name !== undefined && parsed.name.trim() !== card.name) {
          const nextName = parsed.name.trim();
          const uniqueAccountName = await this.systemAccountService.resolveUniqueAccountName(
            userId,
            nextName,
            card.liabilityAccountId,
          );
          card.name = nextName;
          const liabilityAccount = await this.accountRepository.findById(
            card.liabilityAccountId,
            userId,
          );
          if (liabilityAccount) {
            liabilityAccount.name = uniqueAccountName;
            await this.accountRepository.save(liabilityAccount);
          }
        }

        if (parsed.defaultClosingDay !== undefined) {
          card.defaultClosingDay = parsed.defaultClosingDay;
        }

        if (parsed.defaultDueDay !== undefined) {
          card.defaultDueDay = parsed.defaultDueDay;
        }

        if (parsed.creditLimit !== undefined) {
          card.creditLimit =
            parsed.creditLimit !== null ? roundCreditCardMoney(parsed.creditLimit, decimals) : null;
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
          status: card.status,
        });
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
