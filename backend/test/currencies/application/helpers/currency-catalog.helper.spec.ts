import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';
import { syncCurrencyCatalog } from '@/currencies/application/helpers/currency-catalog.helper';
import { Currency } from '@/currencies/domain/models/currency.model';
import { CurrencyRepository } from '@/currencies/domain/repositories/currency.repository';

describe('syncCurrencyCatalog', () => {
  it('inserts missing currencies with uniform cross-rates and updates mismatched defaults', async () => {
    const stored = new Map<string, Currency>([
      [
        'PYG',
        {
          id: 'cur-pyg',
          code: 'PYG',
          name: 'Old PYG',
          symbol: 'Gs',
          rateToBase: 1,
          defaultRateToUsd: 7000,
          isBase: true,
          decimalPlaces: 2,
        },
      ],
    ]);

    const repo = {
      findByCode: jest.fn(async (code: string) => stored.get(code) ?? null),
      createAndSave: jest.fn(async (data: Omit<Currency, 'id'>) => {
        const created: Currency = { id: `cur-${data.code}`, ...data };
        stored.set(created.code, created);
        return created;
      }),
      saveCurrency: jest.fn(async (currency: Currency) => {
        stored.set(currency.code, currency);
        return currency;
      }),
    } as unknown as CurrencyRepository;

    const result = await syncCurrencyCatalog(repo);

    expect(result.globalDefault.code).toBe('PYG');
    expect(result.globalDefault.defaultRateToUsd).toBe(7500);
    expect(result.globalDefault.decimalPlaces).toBe(0);
    expect(result.globalDefault.symbol).toBe('₲');

    expect(result.byCode.size).toBe(CURRENCY_CATALOG_DEFAULTS.length);
    expect(result.byCode.get('USD')?.rateToBase).toBe(7500);
    expect(result.byCode.get('MXN')?.rateToBase).toBe(375);
    expect(result.byCode.get('ARS')?.rateToBase).toBeCloseTo(6.5217, 4);
  });
});
