import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { CreditCardDetailResponse } from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class ToggleArchiveCreditCardUseCase {
  constructor(private readonly dataSource: DataSource) {}

  async archive(
    userId: string,
    cardId: string,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const detail = await buildCreditCardDetail(em, userId, cardId, { timezoneOffset });
      if (!detail.card.canArchive) {
        throw new BadRequestException(
          detail.card.archiveBlockReason ||
            'No se puede archivar la tarjeta mientras tenga deuda o cuotas pendientes.',
        );
      }

      const card = await em.findOne(CreditCardEntity, { where: { id: cardId, userId } });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }

      card.status = 'INACTIVE';
      await em.save(CreditCardEntity, card);
      await em.update(
        AccountEntity,
        { id: card.liabilityAccountId, userId },
        { status: 'INACTIVE' },
      );
    });

    return this.dataSource.transaction('READ COMMITTED', async (em) =>
      buildCreditCardDetail(em, userId, cardId, { timezoneOffset }),
    );
  }

  async reactivate(
    userId: string,
    cardId: string,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, { where: { id: cardId, userId } });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }

      card.status = 'ACTIVE';
      await em.save(CreditCardEntity, card);
      await em.update(AccountEntity, { id: card.liabilityAccountId, userId }, { status: 'ACTIVE' });
    });

    return this.dataSource.transaction('READ COMMITTED', async (em) =>
      buildCreditCardDetail(em, userId, cardId, { timezoneOffset }),
    );
  }
}
