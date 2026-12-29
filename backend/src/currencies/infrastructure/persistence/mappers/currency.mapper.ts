import { Currency, UserCurrencyRate } from '../../../domain/models/currency.model';
import { CurrencyEntity } from '../entities/currency.entity';
import { UserCurrencyRateEntity } from '../entities/user-currency-rate.entity';

export function toDomainCurrency(entity: CurrencyEntity): Currency {
  return {
    id: entity.id,
    code: entity.code,
    name: entity.name,
    symbol: entity.symbol,
    rateToBase: Number(entity.rateToBase),
    defaultRateToUsd: Number(entity.defaultRateToUsd),
    isBase: Boolean(entity.isBase),
    decimalPlaces: Number(entity.decimalPlaces),
  };
}

export function toDomainUserCurrencyRate(entity: UserCurrencyRateEntity): UserCurrencyRate {
  return {
    id: entity.id,
    userId: entity.userId,
    currencyId: entity.currencyId,
    rateToBase: Number(entity.rateToBase),
    updatedAt: entity.updatedAt,
  };
}
