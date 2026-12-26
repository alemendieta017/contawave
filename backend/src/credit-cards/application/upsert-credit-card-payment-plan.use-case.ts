import { Injectable } from '@nestjs/common';
import {
  CreditCardPaymentPlanResponse,
  roundCreditCardMoney,
  UpsertCreditCardPaymentPlanRequest,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { CreditCardPaymentPlanItem } from '../domain/credit-card.model';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { buildCreditCardPaymentPlanForCard } from './credit-card-payment-plan-builder';
import { CreditCardBudgetQueryPort } from './ports/credit-card-budget-query.port';

@Injectable()
export class UpsertCreditCardPaymentPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly budgetQuery: CreditCardBudgetQueryPort,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    dto: UpsertCreditCardPaymentPlanRequest,
    options: { monthsCount?: number; timezoneOffset?: number; referenceDate?: string } = {},
  ): Promise<CreditCardPaymentPlanResponse> {
    const parsed = UpsertCreditCardPaymentPlanRequestSchema.parse(dto);

    return this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        const decimals = card.currency?.decimalPlaces ?? 0;

        if (parsed.resetToTotalero) {
          await this.creditCardRepository.deletePaymentPlanByCard(card.id);
        } else {
          const existingRows =
            (await this.creditCardRepository.findPaymentPlanItems(card.id)) || [];
          const byPeriod = new Map<string, CreditCardPaymentPlanItem>();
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
                await this.creditCardRepository.deletePaymentPlanItem(existing.id);
              }
            } else if (existing) {
              await this.creditCardRepository.savePaymentPlanItem({
                ...existing,
                plannedUsage: usage,
                plannedPayment: payment,
              });
            } else {
              await this.creditCardRepository.savePaymentPlanItem({
                creditCardId: card.id,
                duePeriod: item.duePeriod,
                plannedUsage: usage,
                plannedPayment: payment,
              });
            }
          }
        }

        return buildCreditCardPaymentPlanForCard(
          this.creditCardRepository,
          this.budgetQuery,
          userId,
          cardId,
          {
            ...options,
            userCurrencyService: this.userCurrencyService,
          },
        );
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
