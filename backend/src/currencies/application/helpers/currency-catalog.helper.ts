import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';
import { Currency } from '../../domain/models/currency.model';
import { CurrencyRepository } from '../../domain/repositories/currency.repository';

type CurrencyCatalogDefault = (typeof CURRENCY_CATALOG_DEFAULTS)[number];

function applyCurrencyDefaults(currency: Currency, def: CurrencyCatalogDefault): boolean {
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
  return dirty;
}

async function syncSingleCurrency(
  repo: CurrencyRepository,
  def: CurrencyCatalogDefault,
  globalDefaultDef: CurrencyCatalogDefault,
): Promise<Currency> {
  const legacyRateToBase = def.isGlobalDefault
    ? 1.0
    : Number((globalDefaultDef.defaultRateToUsd / def.defaultRateToUsd).toFixed(4));

  const existing = await repo.findByCode(def.code);
  if (!existing) {
    return repo.createAndSave({
      code: def.code,
      name: def.name,
      symbol: def.symbol,
      rateToBase: legacyRateToBase,
      defaultRateToUsd: def.defaultRateToUsd,
      isBase: def.isGlobalDefault,
      decimalPlaces: def.decimalPlaces,
    });
  }

  return applyCurrencyDefaults(existing, def) ? repo.saveCurrency(existing) : existing;
}

/**
 * Synchronizes the global currency catalog from CURRENCY_CATALOG_DEFAULTS into the persistence store
 * idempotently and returns the global default currency alongside a code-indexed lookup map.
 */
export async function syncCurrencyCatalog(repo: CurrencyRepository): Promise<{
  globalDefault: Currency;
  byCode: Map<string, Currency>;
}> {
  const globalDefaultDef = CURRENCY_CATALOG_DEFAULTS.find((c) => c.isGlobalDefault);
  if (!globalDefaultDef) {
    throw new Error('Global default currency is not configured in CURRENCY_CATALOG_DEFAULTS.');
  }

  const byCode = new Map<string, Currency>();
  let globalDefault: Currency | null = null;

  for (const def of CURRENCY_CATALOG_DEFAULTS) {
    const currency = await syncSingleCurrency(repo, def, globalDefaultDef);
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
