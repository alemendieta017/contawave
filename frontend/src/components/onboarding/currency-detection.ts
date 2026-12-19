import { SupportedCurrencyCode } from '@sistema-contable/shared';
import { parseInputRaw } from '@/lib/utils';

const BRAZIL_TIMEZONES = new Set([
  'America/Sao_Paulo',
  'America/Fortaleza',
  'America/Recife',
  'America/Bahia',
  'America/Manaus',
  'America/Belem',
  'America/Cuiaba',
]);

const EUROPEAN_LANG_PREFIXES = ['es-es', 'fr', 'de', 'it', 'pt-pt', 'nl'] as const;

export function detectRecommendedCurrencyCode(): SupportedCurrencyCode {
  let timeZone = '';
  let language = '';

  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    timeZone = '';
  }

  try {
    if (typeof navigator !== 'undefined') {
      language = navigator.language || navigator.languages?.[0] || '';
    }
  } catch {
    language = '';
  }

  const normalizedLang = language.toLowerCase();

  if (timeZone === 'America/Asuncion' || normalizedLang.startsWith('es-py')) {
    return 'PYG';
  }
  if (timeZone.startsWith('America/Argentina') || normalizedLang.startsWith('es-ar')) {
    return 'ARS';
  }
  if (BRAZIL_TIMEZONES.has(timeZone) || normalizedLang.startsWith('pt-br')) {
    return 'BRL';
  }
  if (timeZone.startsWith('America/Mexico') || normalizedLang.startsWith('es-mx')) {
    return 'MXN';
  }
  if (
    timeZone.startsWith('Europe/') ||
    EUROPEAN_LANG_PREFIXES.some(
      (prefix) => normalizedLang === prefix || normalizedLang.startsWith(`${prefix}-`),
    )
  ) {
    return 'EUR';
  }

  return 'USD';
}

export function parseAmountInput(value: string, decimalPlaces?: number): number {
  const trimmed = value.trim();
  if (!trimmed) {
    return 0;
  }
  const raw = parseInputRaw(trimmed, decimalPlaces);
  if (!raw || raw === '-') {
    return Number.NaN;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

export function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function getCurrencyInputMode(decimalPlaces: number): 'numeric' | 'decimal' {
  return decimalPlaces === 0 ? 'numeric' : 'decimal';
}
