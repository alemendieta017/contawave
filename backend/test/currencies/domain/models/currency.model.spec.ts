import { Currency, UserCurrencyRate } from '@/currencies/domain/models/currency.model';

describe('currency.model', () => {
  it('supports Currency domain representation for base and foreign currencies', () => {
    const base: Currency = {
      id: 'cur-pyg',
      code: 'PYG',
      name: 'Guaraní Paraguayo',
      symbol: '₲',
      rateToBase: 1,
      defaultRateToUsd: 7500,
      isBase: true,
      decimalPlaces: 0,
    };

    const foreign: Currency = {
      id: 'cur-usd',
      code: 'USD',
      name: 'US Dollar',
      symbol: '$',
      rateToBase: 7500,
      defaultRateToUsd: 1,
      isBase: false,
      decimalPlaces: 2,
    };

    expect(base.isBase).toBe(true);
    expect(base.decimalPlaces).toBe(0);
    expect(foreign.isBase).toBe(false);
    expect(foreign.rateToBase).toBe(7500);
  });

  it('supports UserCurrencyRate domain representation', () => {
    const updatedAt = new Date('2026-08-01T12:00:00Z');
    const rate: UserCurrencyRate = {
      id: 'ucr-1',
      userId: 'user-1',
      currencyId: 'cur-usd',
      rateToBase: 7650.5,
      updatedAt,
    };

    expect(rate.userId).toBe('user-1');
    expect(rate.currencyId).toBe('cur-usd');
    expect(rate.rateToBase).toBe(7650.5);
    expect(rate.updatedAt).toBe(updatedAt);
  });
});
