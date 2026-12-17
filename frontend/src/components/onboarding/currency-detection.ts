import { SupportedCurrencyCode } from '@sistema-contable/shared';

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
  if (timeZone.startsWith('America/Sao_Paulo') || normalizedLang.startsWith('pt-br')) {
    return 'BRL';
  }
  if (timeZone.startsWith('America/Mexico') || normalizedLang.startsWith('es-mx')) {
    return 'MXN';
  }
  if (timeZone.startsWith('Europe/')) {
    return 'EUR';
  }

  return 'USD';
}

export function parseAmountInput(value: string): number {
  const trimmed = value.trim();
  if (!trimmed) {
    return 0;
  }
  const normalized = trimmed.replace(/\s+/g, '').replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}
