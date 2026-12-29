import { Injectable } from '@nestjs/common';
import {
  CreditCardPaymentPlanResponse,
  roundCreditCardMoney,
  UpsertCreditCardPaymentPlanRequest,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { CreditCardPaymentPlanItem } from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { buildCreditCardPaymentPlanForCard } from '../helpers/credit-card-payment-plan-builder.helper';
import { CreditCardBudgetQueryPort } from '../ports/credit-card-budget-query.port';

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
          await this.upsertItems(card.id, parsed.items, decimals);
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

  private async upsertItems(
    cardId: string,
    items: UpsertCreditCardPaymentPlanRequest['items'],
    decimals: number,
  ): Promise<void> {
    const existingRows = (await this.creditCardRepository.findPaymentPlanItems(cardId)) || [];
    const byPeriod = new Map<string, CreditCardPaymentPlanItem>();
    for (const row of existingRows) {
      byPeriod.set(row.duePeriod, row);
    }

    for (const item of items) {
      const usage = roundCreditCardMoney(Math.max(0, item.plannedUsage), decimals);
      const payment =
        item.plannedPayment !== null && item.plannedPayment !== undefined
          ? roundCreditCardMoney(Math.max(0, item.plannedPayment), decimals)
          : null;

      await this.syncPaymentPlanItem(
        cardId,
        item.duePeriod,
        usage,
        payment,
        byPeriod.get(item.duePeriod),
      );
    }
  }

  private async syncPaymentPlanItem(
    cardId: string,
    duePeriod: string,
    plannedUsage: number,
    plannedPayment: number | null,
    existing?: CreditCardPaymentPlanItem,
  ): Promise<void> {
    if (plannedUsage === 0 && plannedPayment === null) {
      if (existing) {
        await this.creditCardRepository.deletePaymentPlanItem(existing.id);
      }
      return;
    }

    if (existing) {
      await this.creditCardRepository.savePaymentPlanItem({
        ...existing,
        plannedUsage,
        plannedPayment,
      });
      return;
    }

    await this.creditCardRepository.savePaymentPlanItem({
      creditCardId: cardId,
      duePeriod,
      plannedUsage,
      plannedPayment,
    });
  }
}
