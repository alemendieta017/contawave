import {
  BadRequestException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { EntityManager, Repository } from 'typeorm';
import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { UserCurrencyRateEntity } from '../../infrastructure/database/entities/user-currency-rate.entity';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';
import { UserCurrencyService } from './user-currency.service';

describe('UserCurrencyService', () => {
  const user1Id = '11111111-1111-4111-8111-111111111111';
  const user2Id = '22222222-2222-4222-8222-222222222222';

  let catalog: CurrencyEntity[];
  let users: Map<string, Partial<UserEntity>>;
  let overrides: UserCurrencyRateEntity[];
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
    })) as CurrencyEntity[];

    users = new Map([
      [user1Id, { id: user1Id, baseCurrencyId: currencyIdFor('ARS') }],
      [user2Id, { id: user2Id, baseCurrencyId: null }],
    ]);

    overrides = [];

    const currencyRepo = {
      findOne: jest.fn(async (opts?: any) => {
        if (opts?.where?.id) return catalog.find((c) => c.id === opts.where.id) || null;
        if (opts?.where?.isBase) return catalog.find((c) => c.isBase) || null;
        return catalog[0] || null;
      }),
      find: jest.fn(async () => [...catalog].sort((a, b) => a.code.localeCompare(b.code))),
    } as unknown as Repository<CurrencyEntity>;

    const rateRepo = {
      find: jest.fn(async (opts?: any) =>
        overrides.filter((o) => !opts?.where?.userId || o.userId === opts.where.userId),
      ),
      findOne: jest.fn(
        async (opts?: any) =>
          overrides.find(
            (o) => o.userId === opts?.where?.userId && o.currencyId === opts?.where?.currencyId,
          ) || null,
      ),
      create: jest.fn((data: Partial<UserCurrencyRateEntity>) => ({
        id: `rate-${overrides.length + 1}`,
        updatedAt: new Date(),
        ...data,
      })),
      save: jest.fn(async (entity: UserCurrencyRateEntity) => {
        const idx = overrides.findIndex(
          (o) => o.userId === entity.userId && o.currencyId === entity.currencyId,
        );
        if (idx >= 0) {
          overrides[idx] = entity;
        } else {
          overrides.push(entity);
        }
        return entity;
      }),
    } as unknown as Repository<UserCurrencyRateEntity>;

    const userRepo = {
      findOne: jest.fn(async (opts?: any) => users.get(opts?.where?.id) || null),
    } as unknown as Repository<UserEntity>;

    service = new UserCurrencyService(currencyRepo, rateRepo, userRepo);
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

  it('falls back to first currency when no isBase exists, and throws if catalog is empty', async () => {
    catalog.forEach((c) => {
      c.isBase = false;
    });
    const first = await service.getUserBaseCurrency(user2Id);
    expect(first.id).toBe(catalog[0].id);

    catalog.splice(0, catalog.length);
    await expect(service.getUserBaseCurrency(user2Id)).rejects.toThrow(
      InternalServerErrorException,
    );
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

  it('protects user base currency from rate != 1, rejects rate <= 0, and throws 404 for unknown currency', async () => {
    const arsId = currencyIdFor('ARS');
    const usdId = currencyIdFor('USD');

    await expect(service.upsertUserRate(user1Id, arsId, 2)).rejects.toThrow(BadRequestException);
    await expect(service.upsertUserRate(user1Id, arsId, 1)).resolves.toMatchObject({
      code: 'ARS',
      isBase: true,
      rateToBase: 1,
    });

    await expect(service.upsertUserRate(user1Id, usdId, 0)).rejects.toThrow(BadRequestException);
    await expect(service.upsertUserRate(user1Id, usdId, -50)).rejects.toThrow(BadRequestException);

    await expect(
      service.upsertUserRate(user1Id, '99999999-9999-4999-8999-999999999999', 1200),
    ).rejects.toThrow(NotFoundException);
  });

  it('participates in caller EntityManager when em is provided', async () => {
    const arsId = currencyIdFor('ARS');
    const usdId = currencyIdFor('USD');
    const emMock = {
      findOne: jest.fn(async (entity: any, opts?: any) => {
        if (entity === UserEntity) return { id: user1Id, baseCurrencyId: arsId };
        if (entity === CurrencyEntity) return catalog.find((c) => c.id === opts?.where?.id) || null;
        if (entity === UserCurrencyRateEntity)
          return { userId: user1Id, currencyId: usdId, rateToBase: 1420 };
        return null;
      }),
      find: jest.fn(async (entity: any) => {
        if (entity === CurrencyEntity) return catalog;
        if (entity === UserCurrencyRateEntity) {
          return [{ userId: user1Id, currencyId: usdId, rateToBase: 1420 }];
        }
        return [];
      }),
    } as unknown as EntityManager;

    const rate = await service.getRateToBase(user1Id, usdId, emMock);
    expect(rate).toBe(1420);

    const map = await service.getRateMapForUser(user1Id, emMock);
    expect(map.get(usdId)).toBe(1420);
    expect(map.get(arsId)).toBe(1);
  });
});
