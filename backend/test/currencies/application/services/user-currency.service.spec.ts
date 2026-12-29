import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { Currency, UserCurrencyRate } from '@/currencies/domain/models/currency.model';
import { CurrencyRepository } from '@/currencies/domain/repositories/currency.repository';
import {
  DomainInternalException,
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('UserCurrencyService', () => {
  const user1Id = '11111111-1111-4111-8111-111111111111';
  const user2Id = '22222222-2222-4222-8222-222222222222';

  let catalog: Currency[];
  let userBaseCurrencies: Map<string, string | null>;
  let overrides: UserCurrencyRate[];
  let mockRepo: jest.Mocked<CurrencyRepository>;
  let service: UserCurrencyService;

  const currencyIdFor = (code: string) => {
    const idx = CURRENCY_CATALOG_DEFAULTS.findIndex((c) => c.code === code);
    return `00000000-0000-4000-8000-00000000000${idx + 1}`;
  };

  beforeEach(() => {
    catalog = CURRENCY_CATALOG_DEFAULTS.map((def, index) => ({
      id: `00000000-0000-4000-8000-00000000000${index + 1}`,
      code: def.code,
      name: def.name,
      symbol: def.symbol,
      decimalPlaces: def.decimalPlaces,
      defaultRateToUsd: def.defaultRateToUsd,
      rateToBase: def.code === 'PYG' ? 1 : 7500 / def.defaultRateToUsd,
      isBase: def.isGlobalDefault,
    }));

    userBaseCurrencies = new Map([
      [user1Id, currencyIdFor('ARS')],
      [user2Id, null],
    ]);

    overrides = [];

    mockRepo = {
      findById: jest.fn(async (id: string) => catalog.find((c) => c.id === id) ?? null),
      findByCode: jest.fn(async (code: string) => catalog.find((c) => c.code === code) ?? null),
      findGlobalDefault: jest.fn(async () => catalog.find((c) => c.isBase) ?? null),
      findFirst: jest.fn(async () => catalog[0] ?? null),
      findAllOrdered: jest.fn(async () =>
        [...catalog].sort((a, b) => a.code.localeCompare(b.code)),
      ),
      createAndSave: jest.fn(),
      saveCurrency: jest.fn(),
      findRatesByUser: jest.fn(async (userId: string) =>
        overrides.filter((o) => o.userId === userId),
      ),
      findRateByUserAndCurrency: jest.fn(
        async (userId: string, currencyId: string) =>
          overrides.find((o) => o.userId === userId && o.currencyId === currencyId) ?? null,
      ),
      upsertUserRate: jest.fn(async (userId: string, currencyId: string, rateToBase: number) => {
        const existingIdx = overrides.findIndex(
          (o) => o.userId === userId && o.currencyId === currencyId,
        );
        const record: UserCurrencyRate = {
          id: existingIdx >= 0 ? overrides[existingIdx].id : `rate-${overrides.length + 1}`,
          userId,
          currencyId,
          rateToBase,
          updatedAt: new Date(),
        };
        if (existingIdx >= 0) {
          overrides[existingIdx] = record;
        } else {
          overrides.push(record);
        }
        return record;
      }),
      findUserBaseCurrencyId: jest.fn(async (userId: string) => {
        return userBaseCurrencies.get(userId) ?? null;
      }),
    };

    service = new UserCurrencyService(mockRepo);
  });

  it('computes cross-rates across PYG, USD, ARS, BRL, EUR, MXN for a user with ARS base', async () => {
    const list = await service.getCurrenciesForUser(user1Id);
    expect(list).toHaveLength(6);

    const byCode = new Map(list.map((c) => [c.code, c]));
    expect(byCode.get('ARS')).toMatchObject({ isBase: true, rateToBase: 1, decimalPlaces: 2 });
    expect(byCode.get('USD')).toMatchObject({ isBase: false, rateToBase: 1150, decimalPlaces: 2 });
    expect(byCode.get('PYG')).toMatchObject({
      isBase: false,
      rateToBase: Number((1150 / 7500).toFixed(6)),
      decimalPlaces: 0,
    });
    expect(byCode.get('BRL')).toMatchObject({
      isBase: false,
      rateToBase: Number((1150 / 5.8).toFixed(6)),
    });
    expect(byCode.get('EUR')).toMatchObject({
      isBase: false,
      rateToBase: Number((1150 / 0.92).toFixed(6)),
    });
    expect(byCode.get('MXN')).toMatchObject({
      isBase: false,
      rateToBase: Number((1150 / 20).toFixed(6)),
    });
  });

  it('falls back to global isBase currency when user.baseCurrencyId is null', async () => {
    const base = await service.getUserBaseCurrency(user2Id);
    expect(base.code).toBe('PYG');

    const list = await service.getCurrenciesForUser(user2Id);
    const byCode = new Map(list.map((c) => [c.code, c]));
    expect(byCode.get('PYG')?.isBase).toBe(true);
    expect(byCode.get('PYG')?.rateToBase).toBe(1);
    expect(byCode.get('USD')?.rateToBase).toBe(7500);
  });

  it('falls back to first currency when no isBase exists, and throws DomainInternalException if catalog is empty', async () => {
    catalog.forEach((c) => {
      c.isBase = false;
    });
    const first = await service.getUserBaseCurrency(user2Id);
    expect(first.id).toBe(catalog[0].id);

    catalog.splice(0, catalog.length);
    await expect(service.getUserBaseCurrency(user2Id)).rejects.toThrow(DomainInternalException);
  });

  it('applies user rate overrides without affecting other users', async () => {
    const usdId = currencyIdFor('USD');

    const updated = await service.upsertUserRate(user1Id, usdId, 1280.5);
    expect(updated).toMatchObject({
      id: usdId,
      code: 'USD',
      isBase: false,
      rateToBase: 1280.5,
    });

    // Update same override again (upsert existing)
    await service.upsertUserRate(user1Id, usdId, 1300);

    const user1Rate = await service.getRateToBase(user1Id, usdId);
    const user2Rate = await service.getRateToBase(user2Id, usdId);
    expect(user1Rate).toBe(1300);
    expect(user2Rate).toBe(7500);

    const user1Map = await service.getRateMapForUser(user1Id);
    expect(user1Map.get(usdId)).toBe(1300);
    expect(user1Map.get(currencyIdFor('ARS'))).toBe(1);
  });

  it('protects user base currency from rate != 1, rejects rate <= 0, and throws EntityNotFoundException for unknown currency', async () => {
    const arsId = currencyIdFor('ARS');
    const usdId = currencyIdFor('USD');

    await expect(service.upsertUserRate(user1Id, arsId, 2)).rejects.toThrow(
      DomainValidationException,
    );
    await expect(service.upsertUserRate(user1Id, arsId, 1)).resolves.toMatchObject({
      code: 'ARS',
      isBase: true,
      rateToBase: 1,
    });

    await expect(service.upsertUserRate(user1Id, usdId, 0)).rejects.toThrow(
      DomainValidationException,
    );
    await expect(service.upsertUserRate(user1Id, usdId, -50)).rejects.toThrow(
      DomainValidationException,
    );

    await expect(
      service.upsertUserRate(user1Id, '99999999-9999-4999-8999-999999999999', 1200),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('reads user override rate and rate map cleanly via CurrencyRepository', async () => {
    const arsId = currencyIdFor('ARS');
    const usdId = currencyIdFor('USD');
    overrides.push({
      id: 'rate-override',
      userId: user1Id,
      currencyId: usdId,
      rateToBase: 1420,
      updatedAt: new Date(),
    });

    const rate = await service.getRateToBase(user1Id, usdId);
    expect(rate).toBe(1420);

    const map = await service.getRateMapForUser(user1Id);
    expect(map.get(usdId)).toBe(1420);
    expect(map.get(arsId)).toBe(1);
  });
});
