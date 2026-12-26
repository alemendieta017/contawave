import { CurrencyEntity } from '@/currencies/infrastructure/persistence/entities/currency.entity';
import { UserCurrencyRateEntity } from '@/currencies/infrastructure/persistence/entities/user-currency-rate.entity';
import {
  toDomainCurrency,
  toDomainUserCurrencyRate,
} from '@/currencies/infrastructure/persistence/mappers/currency.mapper';

describe('currency.mapper', () => {
  describe('toDomainCurrency', () => {
    it('maps CurrencyEntity fields and coerces decimal/boolean values', () => {
      const entity = {
        id: 'cur-usd',
        code: 'USD',
        name: 'US Dollar',
        symbol: '$',
        rateToBase: '7500.2500' as unknown as number,
        defaultRateToUsd: '1.000000' as unknown as number,
        isBase: 0 as unknown as boolean,
        decimalPlaces: '2' as unknown as number,
      } as CurrencyEntity;

      const domain = toDomainCurrency(entity);

      expect(domain).toEqual({
        id: 'cur-usd',
        code: 'USD',
        name: 'US Dollar',
        symbol: '$',
        rateToBase: 7500.25,
        defaultRateToUsd: 1,
        isBase: false,
        decimalPlaces: 2,
      });
    });

    it('preserves base currency truthy flag', () => {
      const entity = {
        id: 'cur-pyg',
        code: 'PYG',
        name: 'Guaraní',
        symbol: '₲',
        rateToBase: 1,
        defaultRateToUsd: 7500,
        isBase: true,
        decimalPlaces: 0,
      } as CurrencyEntity;

      const domain = toDomainCurrency(entity);
      expect(domain.isBase).toBe(true);
      expect(domain.decimalPlaces).toBe(0);
    });
  });

  describe('toDomainUserCurrencyRate', () => {
    it('maps UserCurrencyRateEntity and converts decimal rateToBase to number', () => {
      const updatedAt = new Date('2026-08-15T10:00:00Z');
      const entity = {
        id: 'rate-1',
        userId: 'user-1',
        currencyId: 'cur-usd',
        rateToBase: '7800.125000' as unknown as number,
        updatedAt,
      } as UserCurrencyRateEntity;

      const domain = toDomainUserCurrencyRate(entity);

      expect(domain).toEqual({
        id: 'rate-1',
        userId: 'user-1',
        currencyId: 'cur-usd',
        rateToBase: 7800.125,
        updatedAt,
      });
    });
  });
});
