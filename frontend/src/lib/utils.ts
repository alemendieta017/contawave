import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import {
  CURRENCY_CATALOG_DEFAULTS,
  formatMoneyInput,
  parseMoneyInput,
} from '@sistema-contable/shared';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface CurrencyInfo {
  code?: string;
  symbol?: string;
  decimalPlaces?: number;
}

export function resolveCurrencyInfo(currency?: CurrencyInfo | string | null): {
  symbol: string;
  decimalPlaces: number;
} {
  if (!currency) {
    return { symbol: '₲', decimalPlaces: 0 };
  }

  if (typeof currency === 'string') {
    const catalogMatch = CURRENCY_CATALOG_DEFAULTS.find((c) => c.code === currency);
    return catalogMatch
      ? { symbol: catalogMatch.symbol, decimalPlaces: catalogMatch.decimalPlaces }
      : { symbol: currency, decimalPlaces: 2 };
  }

  const catalogMatch = currency.code
    ? CURRENCY_CATALOG_DEFAULTS.find((c) => c.code === currency.code)
    : undefined;

  return {
    symbol: currency.symbol || catalogMatch?.symbol || '₲',
    decimalPlaces: currency.decimalPlaces ?? catalogMatch?.decimalPlaces ?? 2,
  };
}

export function formatCurrency(
  amount: number | string | null | undefined,
  currency?: CurrencyInfo | string | null,
) {
  const { symbol, decimalPlaces: decimals } = resolveCurrencyInfo(currency);

  const rawNum = amount !== null && amount !== undefined ? Number(amount) : 0;
  const numAmount = isNaN(rawNum) ? 0 : rawNum;

  const formatted = numAmount.toLocaleString('es-PY', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return `${symbol} ${formatted}`;
}

export function formatInputDisplay(
  val: string | number | null | undefined,
  decimalPlaces?: number,
): string {
  return formatMoneyInput(val, decimalPlaces);
}

export function parseInputRaw(inputStr: string, decimalPlaces?: number): string {
  return parseMoneyInput(inputStr, { decimalPlaces, allowNegative: true });
}

export function getErrorMessage(error: unknown, fallback = 'Ocurrió un error inesperado'): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg;
    }
    if (Array.isArray(msg) && msg.length > 0) {
      return msg.map(String).join(', ');
    }
  }
  if (typeof error === 'string' && error.trim().length > 0) {
    return error;
  }
  return fallback;
}
