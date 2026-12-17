import { EntityManager } from 'typeorm';
import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';
import { CurrencyEntity } from './entities/currency.entity';

/**
 * Synchronizes the global currency catalog from CURRENCY_CATALOG_DEFAULTS into the database
 * idempotently and returns the global default currency alongside a code-indexed lookup map.
 */
export async function syncCurrencyCatalog(em: EntityManager): Promise<{
  globalDefault: CurrencyEntity;
  byCode: Map<string, CurrencyEntity>;
}> {
  const globalDefaultDef = CURRENCY_CATALOG_DEFAULTS.find((c) => c.isGlobalDefault);
  if (!globalDefaultDef) {
    throw new Error('Global default currency is not configured in CURRENCY_CATALOG_DEFAULTS.');
  }

  const byCode = new Map<string, CurrencyEntity>();
  let globalDefault: CurrencyEntity | null = null;

  for (const def of CURRENCY_CATALOG_DEFAULTS) {
    const legacyRateToBase = def.isGlobalDefault
      ? 1.0
      : Number((globalDefaultDef.defaultRateToUsd / def.defaultRateToUsd).toFixed(4));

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
    } else {
      let dirty = false;
      if (Number(currency.defaultRateToUsd) !== def.defaultRateToUsd) {
        currency.defaultRateToUsd = def.defaultRateToUsd;
        dirty = true;
      }
      if (currency.decimalPlaces !== def.decimalPlaces) {
        currency.decimalPlaces = def.decimalPlaces;
        dirty = true;
      }
      if (currency.symbol !== def.symbol) {
        currency.symbol = def.symbol;
        dirty = true;
      }
      if (currency.name !== def.name) {
        currency.name = def.name;
        dirty = true;
      }
      if (dirty) {
        currency = await em.save(CurrencyEntity, currency);
      }
    }

    byCode.set(def.code, currency);
    if (def.isGlobalDefault) {
      globalDefault = currency;
    }
  }

  if (!globalDefault) {
    throw new Error('Global default currency failed to synchronize.');
  }

  return { globalDefault, byCode };
}
