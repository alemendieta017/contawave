import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  CreditCardDetailResponse,
  roundCreditCardMoney,
  UpdateCreditCardRequest,
  UpdateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class UpdateCreditCardUseCase {
  constructor(
    private readonly dataSource: DataSource,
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

    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['currency', 'liabilityAccount'],
      });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }

      const decimals = card.currency?.decimalPlaces ?? 0;

      if (parsed.name !== undefined && parsed.name.trim() !== card.name) {
        const nextName = parsed.name.trim();
        const uniqueAccountName = await this.systemAccountService.resolveUniqueAccountName(
          em,
          userId,
          nextName,
          card.liabilityAccountId,
        );
        card.name = nextName;
        if (card.liabilityAccount) {
          card.liabilityAccount.name = uniqueAccountName;
          await em.save(AccountEntity, card.liabilityAccount);
        } else {
          await em.update(
            AccountEntity,
            { id: card.liabilityAccountId, userId },
            { name: uniqueAccountName },
          );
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

      await em.save(CreditCardEntity, card);
    });

    return this.dataSource.transaction('READ COMMITTED', async (em) =>
      buildCreditCardDetail(em, userId, cardId, {
        timezoneOffset,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
