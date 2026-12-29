import { Injectable } from '@nestjs/common';
import {
  CashFlowCommitmentSource,
  roundCreditCardMoney,
  ScheduledCashFlowItem,
} from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { resolveTodayIso } from '../../domain/calculators/credit-card-calculator';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { buildCreditCardPaymentPlanForCard } from '../helpers/credit-card-payment-plan-builder.helper';
import { CreditCardBudgetQueryPort } from '../ports/credit-card-budget-query.port';

function monthDiff(fromPeriod: string, toPeriod: string): number {
  const [fy, fm] = fromPeriod.split('-').map(Number);
  const [ty, tm] = toPeriod.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

interface CardCashFlowRow {
  duePeriod: string;
  statementDueDate: string;
  periodStatus: string;
  forecastOutflowBase: number;
  forecastInflowBase: number;
}

function appendCashFlowItemsForRow(
  items: ScheduledCashFlowItem[],
  card: { id: string; name: string; liabilityAccountId: string },
  row: CardCashFlowRow,
  startDate: string,
  endDate: string,
  todayIso: string,
): void {
  if (row.forecastOutflowBase > 0) {
    // If ACTUAL month is past due date and still unpaid, pin dueDate inside ACTUAL month [startDate, endDate]
    const outflowDate =
      row.periodStatus === 'ACTUAL' && row.statementDueDate.substring(0, 7) !== row.duePeriod
        ? todayIso
        : row.statementDueDate;
    if (outflowDate >= startDate && outflowDate <= endDate) {
      items.push({
        dueDate: outflowDate,
        periodName: row.duePeriod,
        amount: roundCreditCardMoney(Math.max(0, row.forecastOutflowBase), 4),
        direction: 'OUTFLOW',
        categoryAccountId: card.liabilityAccountId,
        controlAccountId: card.liabilityAccountId,
        sourceType: 'CREDIT_CARD',
        sourceId: `${card.id}:${row.duePeriod}:outflow`,
        label: `${card.name} · Pago estimado (${row.duePeriod})`,
      });
    }
  }

  if (row.forecastInflowBase > 0) {
    const usageDate = row.periodStatus === 'ACTUAL' ? todayIso : `${row.duePeriod}-01`;
    if (usageDate >= startDate && usageDate <= endDate) {
      items.push({
        dueDate: usageDate,
        periodName: row.duePeriod,
        amount: roundCreditCardMoney(Math.max(0, row.forecastInflowBase), 4),
        direction: 'INFLOW',
        categoryAccountId: card.liabilityAccountId,
        controlAccountId: card.liabilityAccountId,
        sourceType: 'CREDIT_CARD',
        sourceId: `${card.id}:${row.duePeriod}:usage`,
        label: `${card.name} · Uso previsto (${row.duePeriod})`,
      });
    }
  }
}

@Injectable()
export class CreditCardCashFlowAdapter implements CashFlowCommitmentSource {
  constructor(
    private readonly creditCardRepository: CreditCardRepository,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly budgetQuery: CreditCardBudgetQueryPort,
  ) {}

  async getScheduledCashFlowItems(
    userId: string,
    startDate: string,
    endDate: string,
    referenceDate?: string,
  ): Promise<ScheduledCashFlowItem[]> {
    const todayIso = referenceDate || resolveTodayIso();
    const todayMonth = todayIso.substring(0, 7);
    const endMonth = endDate.substring(0, 7);
    const monthsNeeded = Math.max(12, Math.min(24, monthDiff(todayMonth, endMonth) + 2));

    const cards = (await this.creditCardRepository.findByUser(userId, 'ACTIVE')) || [];

    if (cards.length === 0) {
      return [];
    }

    const items: ScheduledCashFlowItem[] = [];
    const rateMap = await this.userCurrencyService.getRateMapForUser(userId);

    for (const card of cards) {
      const plan = await buildCreditCardPaymentPlanForCard(
        this.creditCardRepository,
        this.budgetQuery,
        userId,
        card,
        {
          monthsCount: monthsNeeded,
          referenceDate: todayIso,
          rateToBase: rateMap.get(card.currencyId),
          userCurrencyService: this.userCurrencyService,
        },
      );

      for (const row of plan.rows) {
        appendCashFlowItemsForRow(items, card, row, startDate, endDate, todayIso);
      }
    }

    return items;
  }
}
