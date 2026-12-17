import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  CashFlowCommitmentSource,
  roundCreditCardMoney,
  ScheduledCashFlowItem,
} from '@sistema-contable/shared';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { resolveTodayIso } from '../../domain/credit-cards/credit-card-calculator';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { buildCreditCardPaymentPlanForCard } from './credit-card-payment-plan-builder';

function monthDiff(fromPeriod: string, toPeriod: string): number {
  const [fy, fm] = fromPeriod.split('-').map(Number);
  const [ty, tm] = toPeriod.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm);
}

@Injectable()
export class CreditCardCashFlowAdapter implements CashFlowCommitmentSource {
  constructor(
    @InjectRepository(CreditCardEntity)
    private readonly creditCardRepository: Repository<CreditCardEntity>,
    private readonly userCurrencyService: UserCurrencyService,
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

    const cards =
      (await this.creditCardRepository.find({
        where: { userId, status: 'ACTIVE' },
        relations: [
          'currency',
          'liabilityAccount',
          'statements',
          'installmentPlans',
          'installmentPlans.installments',
          'installmentPlans.categoryAccount',
          'installmentPlans.interestExpenseAccount',
        ],
      })) || [];

    if (cards.length === 0) {
      return [];
    }

    const items: ScheduledCashFlowItem[] = [];
    const em = this.creditCardRepository.manager;
    const rateMap = await this.userCurrencyService.getRateMapForUser(userId, em);

    for (const card of cards) {
      const plan = await buildCreditCardPaymentPlanForCard(em, userId, card, {
        monthsCount: monthsNeeded,
        referenceDate: todayIso,
        rateToBase: rateMap.get(card.currencyId),
        userCurrencyService: this.userCurrencyService,
      });

      for (const row of plan.rows) {
        if (row.forecastOutflowBase > 0) {
          // If ACTUAL month is past due date and still unpaid, pin dueDate inside ACTUAL month [startDate, endDate]
          let outflowDate = row.statementDueDate;
          if (row.periodStatus === 'ACTUAL' && outflowDate.substring(0, 7) !== row.duePeriod) {
            outflowDate = todayIso;
          }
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
    }

    return items;
  }
}
