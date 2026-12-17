import { EntityManager } from 'typeorm';
import { UserEntity } from '../../entities/user.entity';
import { CurrencyEntity } from '../../entities/currency.entity';
import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';
import * as bcrypt from 'bcrypt';

export async function baseScenario(
  em: EntityManager,
): Promise<{ user: UserEntity; baseCurrency: CurrencyEntity }> {
  // 1. Sembrar catálogo completo de monedas por defecto desde CURRENCY_CATALOG_DEFAULTS
  const pygDefault = CURRENCY_CATALOG_DEFAULTS.find((c) => c.code === 'PYG');
  const pygPerUsd = pygDefault?.defaultRateToUsd ?? 7500;
  let pyg: CurrencyEntity | null = null;

  for (const def of CURRENCY_CATALOG_DEFAULTS) {
    const legacyRateToBase = def.isGlobalDefault
      ? 1.0
      : def.code === 'USD'
        ? pygPerUsd
        : Number((pygPerUsd / def.defaultRateToUsd).toFixed(4));

    let currency = await em.findOne(CurrencyEntity, { where: { code: def.code } });
    if (!currency) {
      currency = em.create(CurrencyEntity, {
        code: def.code,
        name: def.name,
        symbol: def.symbol,
        rateToBase: legacyRateToBase,
        defaultRateToUsd: def.defaultRateToUsd,
        isBase: def.isGlobalDefault,
        decimalPlaces: def.decimalPlaces,
      });
      currency = await em.save(CurrencyEntity, currency);
      console.log(`[SEED] Moneda ${def.code} sembrada.`);
    } else if (Number(currency.defaultRateToUsd) !== def.defaultRateToUsd) {
      currency.defaultRateToUsd = def.defaultRateToUsd;
      currency = await em.save(CurrencyEntity, currency);
    }

    if (def.code === 'PYG') {
      pyg = currency;
    }
  }

  if (!pyg) {
    throw new Error('Default base currency PYG was not seeded.');
  }

  // 2. Sembrar usuario de pruebas
  const email = 'test@sistema.com';
  let user = await em.findOne(UserEntity, { where: { email } });
  if (!user) {
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('password123', salt);

    user = em.create(UserEntity, {
      email,
      passwordHash,
      isOnboarded: true,
      baseCurrencyId: pyg.id,
    });
    user = await em.save(UserEntity, user);
    console.log(`[SEED] Usuario de pruebas creado: ${email} con contraseña "password123"`);
  }

  return { user, baseCurrency: pyg };
}
