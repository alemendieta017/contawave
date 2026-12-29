import { Injectable } from '@nestjs/common';
import {
  CreditCardDetailResponse,
  CreditCardListItemDto,
  CreditCardsListResponse,
} from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../../domain/calculators/credit-card-calculator';
import { computeCreditCardState } from '../../domain/calculators/credit-card-statement-calculator';
import { CreditCard } from '../../domain/models/credit-card.model';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import {
  mapCreditCardStateToDetailResponse,
  mapCreditCardsListResponse,
} from '../mappers/credit-card.mapper';

export interface CreditCardLoadOptions {
  requestedPeriod?: string;
  timezoneOffset?: number;
  cycleOverridesMap?: Map<string, string>;
  rateToBase?: number;
}

export async function resolveCardRateToBase(
  card: { currencyId: string; currency?: { rateToBase?: number | string | null } | null },
  userId: string,
  options?: { rateToBase?: number; userCurrencyService?: UserCurrencyService },
): Promise<number> {
  if (options?.rateToBase !== undefined && options.rateToBase > 0) {
    return options.rateToBase;
  }
  if (options?.userCurrencyService) {
    return options.userCurrencyService.getRateToBase(userId, card.currencyId);
  }
  const fallback = Number(card.currency?.rateToBase || 1);
  return fallback > 0 ? fallback : 1;
}

@Injectable()
export class CreditCardReadService {
  constructor(
    private readonly creditCardRepository: CreditCardRepository,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async getCardDetailFromCard(
    userId: string,
    card: CreditCard,
    options: CreditCardLoadOptions = {},
  ): Promise<CreditCardDetailResponse> {
    const todayIso = resolveTodayIso(options.timezoneOffset);
    const nowIso = new Date().toISOString();
    const rateToBase = await resolveCardRateToBase(card, userId, {
      rateToBase: options.rateToBase,
      userCurrencyService: this.userCurrencyService,
    });

    const transactions = await this.creditCardRepository.loadCardTransactions(
      userId,
      card.liabilityAccountId,
    );
    const cycleOverridesMap =
      options.cycleOverridesMap ??
      (await this.creditCardRepository.loadCycleOverridesForCard(card.id));

    const state = computeCreditCardState({
      card,
      transactions,
      cycleOverridesMap,
      todayIso,
      rateToBase,
      nowIso,
      requestedPeriod: options.requestedPeriod,
    });

    return mapCreditCardStateToDetailResponse(state);
  }

  async getCardDetail(
    userId: string,
    cardId: string,
    options: CreditCardLoadOptions = {},
  ): Promise<CreditCardDetailResponse> {
    const card = await this.creditCardRepository.findById(cardId, userId);
    if (!card) {
      throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
    }

    return this.getCardDetailFromCard(userId, card, options);
  }

  async getCardsList(
    userId: string,
    timezoneOffsetOrOptions?: number | { timezoneOffset?: number },
  ): Promise<CreditCardsListResponse> {
    const timezoneOffset =
      typeof timezoneOffsetOrOptions === 'number'
        ? timezoneOffsetOrOptions
        : timezoneOffsetOrOptions?.timezoneOffset;

    const todayIso = resolveTodayIso(timezoneOffset);
    const allCards = (await this.creditCardRepository.findByUser(userId)) || [];

    const rateMap =
      allCards.length > 0 ? await this.userCurrencyService.getRateMapForUser(userId) : undefined;

    const activeItems: CreditCardListItemDto[] = [];
    const archivedItems: CreditCardListItemDto[] = [];

    for (const card of allCards) {
      const detail = await this.getCardDetailFromCard(userId, card, {
        timezoneOffset,
        rateToBase: rateMap?.get(card.currencyId),
      });
      if (detail.card.status === 'ACTIVE') {
        activeItems.push(detail.card);
      } else {
        archivedItems.push(detail.card);
      }
    }

    return mapCreditCardsListResponse(activeItems, archivedItems, todayIso);
  }
}
