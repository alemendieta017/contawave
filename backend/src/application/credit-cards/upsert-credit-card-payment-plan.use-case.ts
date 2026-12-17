import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import {
  CreditCardPaymentPlanResponse,
  roundCreditCardMoney,
  UpsertCreditCardPaymentPlanRequest,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardPaymentPlanEntity } from '../../infrastructure/database/entities/credit-card-payment-plan.entity';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardPaymentPlanForCard } from './credit-card-payment-plan-builder';

@Injectable()
export class UpsertCreditCardPaymentPlanUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    dto: UpsertCreditCardPaymentPlanRequest,
    options: { monthsCount?: number; timezoneOffset?: number; referenceDate?: string } = {},
  ): Promise<CreditCardPaymentPlanResponse> {
    const parsed = UpsertCreditCardPaymentPlanRequestSchema.parse(dto);

    return this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['currency'],
      });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }

      const decimals = card.currency?.decimalPlaces ?? 0;

      if (parsed.resetToTotalero) {
        await em.delete(CreditCardPaymentPlanEntity, { creditCardId: card.id });
      } else {
        const existingRows =
          (await em.find(CreditCardPaymentPlanEntity, {
            where: { creditCardId: card.id },
          })) || [];
        const byPeriod = new Map<string, CreditCardPaymentPlanEntity>();
        for (const row of existingRows) {
          byPeriod.set(row.duePeriod, row);
        }

        for (const item of parsed.items) {
          const usage = roundCreditCardMoney(Math.max(0, item.plannedUsage), decimals);
          const payment =
            item.plannedPayment !== null && item.plannedPayment !== undefined
              ? roundCreditCardMoney(Math.max(0, item.plannedPayment), decimals)
              : null;

          const existing = byPeriod.get(item.duePeriod);
          if (usage === 0 && payment === null) {
            if (existing) {
              await em.delete(CreditCardPaymentPlanEntity, { id: existing.id });
            }
          } else if (existing) {
            existing.plannedUsage = usage;
            existing.plannedPayment = payment;
            await em.save(CreditCardPaymentPlanEntity, existing);
          } else {
            await em.save(
              CreditCardPaymentPlanEntity,
              em.create(CreditCardPaymentPlanEntity, {
                creditCardId: card.id,
                duePeriod: item.duePeriod,
                plannedUsage: usage,
                plannedPayment: payment,
              }),
            );
          }
        }
      }

      return buildCreditCardPaymentPlanForCard(em, userId, cardId, {
        ...options,
        userCurrencyService: this.userCurrencyService,
      });
    });
  }
}
