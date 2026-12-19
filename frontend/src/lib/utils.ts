import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';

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

export function formatLocalDateWithOffset(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr;
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const localDate = new Date(year, month - 1, day);

  const offsetMinutes = localDate.getTimezoneOffset();
  const sign = offsetMinutes > 0 ? '-' : '+';
  const absOffset = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absOffset / 60)).padStart(2, '0');
  const mins = String(absOffset % 60).padStart(2, '0');
  const offsetStr = `${sign}${hours}:${mins}`;

  const formattedMonth = String(month).padStart(2, '0');
  const formattedDay = String(day).padStart(2, '0');
  return `${year}-${formattedMonth}-${formattedDay}T00:00:00.000${offsetStr}`;
}

export function formatLocalDateEndWithOffset(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return dateStr;
  }
  const [year, month, day] = dateStr.split('-').map(Number);
  const localDate = new Date(year, month - 1, day);

  const offsetMinutes = localDate.getTimezoneOffset();
  const sign = offsetMinutes > 0 ? '-' : '+';
  const absOffset = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absOffset / 60)).padStart(2, '0');
  const mins = String(absOffset % 60).padStart(2, '0');
  const offsetStr = `${sign}${hours}:${mins}`;

  const formattedMonth = String(month).padStart(2, '0');
  const formattedDay = String(day).padStart(2, '0');
  return `${year}-${formattedMonth}-${formattedDay}T23:59:59.999${offsetStr}`;
}

export function formatLocalDateTimeWithOffset(dateTimeStr: string): string {
  if (!dateTimeStr || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(dateTimeStr)) {
    return dateTimeStr;
  }
  const [datePart, timePart] = dateTimeStr.split('T');
  const [year, month, day] = datePart.split('-').map(Number);
  const [hour, minute] = timePart.split(':').map(Number);
  const localDate = new Date(year, month - 1, day, hour, minute);

  const offsetMinutes = localDate.getTimezoneOffset();
  const sign = offsetMinutes > 0 ? '-' : '+';
  const absOffset = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absOffset / 60)).padStart(2, '0');
  const mins = String(absOffset % 60).padStart(2, '0');
  const offsetStr = `${sign}${hours}:${mins}`;

  const formattedMonth = String(month).padStart(2, '0');
  const formattedDay = String(day).padStart(2, '0');
  const formattedHour = String(hour).padStart(2, '0');
  const formattedMinute = String(minute).padStart(2, '0');
  return `${year}-${formattedMonth}-${formattedDay}T${formattedHour}:${formattedMinute}:00.000${offsetStr}`;
}

export function formatInputDisplay(val: string | number | null | undefined): string {
  if (val === null || val === undefined || val === '') return '';
  const str = String(val);
  if (str === '-') return '-';
  const isNegative = str.startsWith('-');
  const clean = str.replace(/^-/, '');
  const [intPart, decPart] = clean.split('.');
  const formattedInt = intPart === '' ? '' : Number(intPart).toLocaleString('es-PY');
  if (decPart !== undefined) {
    return (isNegative ? '-' : '') + formattedInt + (decPart ? ',' + decPart : '');
  }
  return (isNegative ? '-' : '') + formattedInt;
}

export function parseInputRaw(inputStr: string, decimalPlaces?: number): string {
  if (!inputStr) return '';
  if (inputStr === '-') return '-';
  const isNegative = inputStr.startsWith('-');
  const clean = inputStr.replace(/^-/, '').trim();

  // Zero-decimal currencies (e.g. PYG): never treat dots or commas as decimal separators.
  if (decimalPlaces === 0) {
    const intPart = clean.replace(/\D/g, '');
    return (isNegative ? '-' : '') + intPart;
  }

  // If contains comma, comma is decimal and dots are thousand separators: "1.500,50" -> "1500.50"
  if (clean.includes(',')) {
    const withoutDots = clean.replace(/\./g, '');
    const parts = withoutDots.split(',');
    const intPart = parts[0].replace(/\D/g, '');
    const decPart = parts.slice(1).join('').replace(/\D/g, '');
    return (isNegative ? '-' : '') + intPart + (decPart ? '.' + decPart : '');
  }

  // If contains dots
  const dotCount = (clean.match(/\./g) || []).length;
  if (dotCount > 1) {
    // Multiple dots are always thousand separators: "1.000.000" -> "1000000"
    const intPart = clean.replace(/\./g, '').replace(/\D/g, '');
    return (isNegative ? '-' : '') + intPart;
  } else if (dotCount === 1) {
    const parts = clean.split('.');
    const intPart = parts[0].replace(/\D/g, '');
    const decPart = parts[1].replace(/\D/g, '');
    // When typing into a formatted es-PY input (e.g. "1.000" -> "1.0000"),
    // 3 or more digits after a single dot represent a thousands group, not decimals.
    if (decPart.length >= 3) {
      return (isNegative ? '-' : '') + intPart + decPart;
    }
    return (isNegative ? '-' : '') + intPart + (decPart ? '.' + decPart : '');
  }

  // Only digits
  const intPart = clean.replace(/\D/g, '');
  return (isNegative ? '-' : '') + intPart;
}
