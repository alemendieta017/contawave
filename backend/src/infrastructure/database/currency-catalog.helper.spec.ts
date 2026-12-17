import { EntityManager } from 'typeorm';
import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';
import { syncCurrencyCatalog } from './currency-catalog.helper';
import { CurrencyEntity } from './entities/currency.entity';

describe('syncCurrencyCatalog', () => {
  it('inserts missing currencies with uniform cross-rates and updates mismatched defaults', async () => {
    const stored = new Map<string, CurrencyEntity>([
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
        } as CurrencyEntity,
      ],
    ]);

    const em = {
      findOne: jest.fn(async (_entity, opts: { where: { code: string } }) => {
        return stored.get(opts.where.code) ?? null;
      }),
      create: jest.fn((_entity, data: Partial<CurrencyEntity>) => ({
        id: `cur-${data.code}`,
        ...data,
      })),
      save: jest.fn(async (_entity, entity: CurrencyEntity) => {
        stored.set(entity.code, entity);
        return entity;
      }),
    } as unknown as EntityManager;

    const result = await syncCurrencyCatalog(em);

    expect(result.globalDefault.code).toBe('PYG');
    expect(result.globalDefault.defaultRateToUsd).toBe(7500);
    expect(result.globalDefault.decimalPlaces).toBe(0);
    expect(result.globalDefault.symbol).toBe('₲');

    expect(result.byCode.size).toBe(CURRENCY_CATALOG_DEFAULTS.length);
    expect(result.byCode.get('USD')?.rateToBase).toBe(7500);
    expect(result.byCode.get('MXN')?.rateToBase).toBe(375);
    expect(result.byCode.get('ARS')?.rateToBase).toBe(6.5217);
  });
});
