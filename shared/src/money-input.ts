export interface ParseMoneyInputOptions {
  /** Number of allowed decimal places (0 for PYG, 2 for USD/EUR/BRL/ARS/MXN). Omit to infer from input. */
  decimalPlaces?: number;
  /** Whether negative values (leading '-') are permitted. Default: false. */
  allowNegative?: boolean;
}

export interface LiveMoneyEditOptions extends ParseMoneyInputOptions {
  /** Whether this edit came from a clipboard paste event. */
  isPaste?: boolean;
  /** Cursor index (selectionStart) in `nextValue` after the browser applied the edit. */
  selectionStart?: number | null;
  /** Last navigation/deletion key pressed ('Backspace' | 'Delete' | other) for separator deletion UX. */
  lastKey?: string | null;
}

export interface LiveMoneyEditResult {
  /** Canonical raw string (dot as decimal separator, no thousands separators, e.g. "1500000", "1500.50", "10."). */
  raw: string;
  /** Formatted es-PY display string (dot thousands, comma decimals, e.g. "1.500.000", "1.500,50", "10,"). */
  display: string;
  /** Parsed finite number, or null when empty / lone minus sign. */
  numeric: number | null;
  /** Desired caret position inside `display`, or null if unchanged / end. */
  cursor: number | null;
}

/**
 * Groups an integer digit string with dot ('.') thousands separators without relying on
 * floating-point conversion or host ICU locale quirks.
 */
export function formatIntegerDigits(digits: string): string {
  if (!digits) return '';
  const cleaned = digits.replace(/\D/g, '');
  if (!cleaned) return '';
  const normalized = cleaned.replace(/^0+(?=\d)/, '');
  let grouped = '';
  for (let i = 0; i < normalized.length; i++) {
    if (i > 0 && (normalized.length - i) % 3 === 0) {
      grouped += '.';
    }
    grouped += normalized[i];
  }
  return grouped;
}

function clampDecimalDigits(decDigits: string, decimalPlaces?: number): string {
  if (decimalPlaces === undefined) return decDigits;
  if (decimalPlaces <= 0) return '';
  return decDigits.slice(0, decimalPlaces);
}

/**
 * Converts a JS number into a plain decimal string (never scientific notation for typical financial figures).
 */
function numberToCanonicalString(val: number, decimalPlaces?: number): string {
  if (!Number.isFinite(val)) return '';
  if (decimalPlaces === 0) {
    return String(Math.round(val));
  }
  if (decimalPlaces !== undefined && decimalPlaces > 0) {
    // Round to decimalPlaces to avoid floating-point artifacts (e.g. 1.005 -> 1.01),
    // then strip unnecessary trailing zeros while keeping significant decimals.
    const fixed = val.toFixed(decimalPlaces);
    let end = fixed.length;
    while (end > 0 && fixed[end - 1] === '0') {
      end--;
    }
    if (end > 0 && fixed[end - 1] === '.') {
      end--;
    }
    return fixed.slice(0, end) || '0';
  }
  return String(val);
}

function formatZeroDecimalMoneyInput(unsigned: string, isNegative: boolean): string {
  // If a canonical decimal string (e.g. "1500000.00" from DB) is passed for a 0-decimal currency,
  // round/truncate the fractional part rather than concatenating fractional zeros into integer digits.
  if (/^\d+\.\d+$/.test(unsigned)) {
    const rounded = Math.round(Number(unsigned));
    if (!Number.isFinite(rounded)) return '';
    const formatted = formatIntegerDigits(String(rounded));
    return (isNegative && rounded !== 0 ? '-' : '') + formatted;
  }
  const intDigits = unsigned.replace(/\D/g, '');
  if (!intDigits) return isNegative ? '-' : '';
  return (isNegative ? '-' : '') + formatIntegerDigits(intDigits);
}

/**
 * Formats a canonical raw string (dot = decimal separator, no thousands separators) or number
 * into the ContaWave es-PY display format ('.' for thousands, ',' for decimals).
 *
 * Examples:
 * - formatMoneyInput(1500000, 0) -> "1.500.000"
 * - formatMoneyInput("1500000.00", 0) -> "1.500.000"
 * - formatMoneyInput("1500.50", 2) -> "1.500,50"
 * - formatMoneyInput("1500.", 2) -> "1.500,"
 * - formatMoneyInput("-250.5", 2) -> "-250,5"
 */
export function formatMoneyInput(
  val: string | number | null | undefined,
  decimalPlaces?: number,
): string {
  if (val === null || val === undefined || val === '') return '';

  const str =
    typeof val === 'number' ? numberToCanonicalString(val, decimalPlaces) : String(val).trim();

  if (!str) return '';
  if (str === '-') return '-';

  const isNegative = str.startsWith('-');
  const unsigned = isNegative ? str.slice(1) : str;

  if (decimalPlaces === 0) {
    return formatZeroDecimalMoneyInput(unsigned, isNegative);
  }

  const sign = isNegative ? '-' : '';
  const dotIdx = unsigned.indexOf('.');
  if (dotIdx !== -1) {
    const rawInt = unsigned.slice(0, dotIdx).replace(/\D/g, '');
    const rawDec = clampDecimalDigits(unsigned.slice(dotIdx + 1).replace(/\D/g, ''), decimalPlaces);
    const formattedInt = rawInt === '' ? '0' : formatIntegerDigits(rawInt);
    return sign + formattedInt + ',' + rawDec;
  }

  const rawInt = unsigned.replace(/\D/g, '');
  if (!rawInt) return sign;
  return sign + formatIntegerDigits(rawInt);
}

function normalizeIntDigits(value: string): string {
  return value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
}

function parseZeroDecimalMoneyInput(unsigned: string, sign: string): string {
  // Special case for pasting bank/spreadsheet formatted zero-decimal amounts like "1.500.000,00"
  // or "1,500,000.00": both separators appear and the trailing group has 1-2 digits.
  const cleanSymbols = unsigned.replace(/[^\d.,]/g, '');
  if (cleanSymbols.includes('.') && cleanSymbols.includes(',')) {
    const sepIdx = Math.max(cleanSymbols.lastIndexOf(','), cleanSymbols.lastIndexOf('.'));
    if (cleanSymbols.slice(sepIdx + 1).length <= 2) {
      return sign + normalizeIntDigits(cleanSymbols.slice(0, sepIdx));
    }
  }

  const digitsOnly = normalizeIntDigits(unsigned);
  return digitsOnly ? sign + digitsOnly : sign;
}

function parseBothSeparators(clean: string, sign: string, decimalPlaces?: number): string {
  // Both comma and dot present: whichever appears last is the decimal separator (if 0..maxDec digits follow)
  const sepIdx = Math.max(clean.lastIndexOf(','), clean.lastIndexOf('.'));
  const intPart = normalizeIntDigits(clean.slice(0, sepIdx));
  const decPart = clampDecimalDigits(clean.slice(sepIdx + 1).replace(/\D/g, ''), decimalPlaces);
  return sign + (intPart || '0') + '.' + decPart;
}

function parseCommaOnly(clean: string, sign: string, decimalPlaces?: number): string {
  const commaCount = (clean.match(/,/g) || []).length;
  if (commaCount > 1) {
    // Multiple commas are always US thousand separators: "1,500,000" -> "1500000"
    return sign + normalizeIntDigits(clean);
  }
  const commaIdx = clean.indexOf(',');
  const rawInt = normalizeIntDigits(clean.slice(0, commaIdx));
  const rawDec = clean.slice(commaIdx + 1).replace(/\D/g, '');
  const decPart = clampDecimalDigits(rawDec, decimalPlaces);
  return sign + (rawInt || '0') + '.' + decPart;
}

function parseDotOnly(clean: string, sign: string, decimalPlaces?: number): string {
  const dotCount = (clean.match(/\./g) || []).length;
  if (dotCount > 1) {
    // Multiple dots are always thousand separators: "1.000.000" -> "1000000"
    return sign + normalizeIntDigits(clean);
  }
  const dotIdx = clean.indexOf('.');
  const rawInt = clean.slice(0, dotIdx).replace(/\D/g, '');
  const rawDec = clean.slice(dotIdx + 1).replace(/\D/g, '');
  // In es-PY formatted inputs, 3+ digits after a single dot are a thousands group (e.g. "5.000", "1.0000")
  const maxDecThreshold = decimalPlaces !== undefined ? Math.max(decimalPlaces, 2) : 2;
  if (rawDec.length > maxDecThreshold) {
    return sign + (rawInt + rawDec).replace(/^0+(?=\d)/, '');
  }
  const safeInt = rawInt.replace(/^0+(?=\d)/, '') || '0';
  const decPart = clampDecimalDigits(rawDec, decimalPlaces);
  return sign + safeInt + '.' + decPart;
}

/**
 * Stateless parser converting a user-typed or pasted monetary string into a canonical raw string
 * (dot = decimal separator, no thousands separators).
 *
 * Handles:
 * - Zero-decimal currencies (PYG): never creates decimals from dots or commas.
 * - es-PY format: "1.500,50" -> "1500.50", "10," -> "10."
 * - US format: "1,500.50" -> "1500.50", "150.50" -> "150.50"
 * - Multiple separators: "1.500.000" / "1,500,000" -> "1500000"
 * - Pasted currency symbols & whitespace: "₲ 1.500.000" -> "1500000", "$ 1.234,50" -> "1234.50"
 */
export function parseMoneyInput(inputStr: string, options: ParseMoneyInputOptions = {}): string {
  const { decimalPlaces, allowNegative = false } = options;

  if (!inputStr) return '';
  const trimmed = inputStr.trim();
  if (!trimmed) return '';

  const isNegative = allowNegative && trimmed.startsWith('-');
  const sign = isNegative ? '-' : '';
  const unsigned = (trimmed.startsWith('-') ? trimmed.slice(1) : trimmed).trim();

  if (!unsigned) {
    return sign;
  }

  // Zero-decimal currencies (e.g. PYG): NEVER treat dots or commas as decimal separators.
  if (decimalPlaces === 0) {
    return parseZeroDecimalMoneyInput(unsigned, sign);
  }

  // Strip currency symbols, letters, and whitespace while keeping digits, dots, and commas
  const clean = unsigned.replace(/[^\d.,]/g, '');
  if (!clean) {
    return sign;
  }

  const hasComma = clean.includes(',');
  const hasDot = clean.includes('.');

  if (hasComma && hasDot) {
    return parseBothSeparators(clean, sign, decimalPlaces);
  }
  if (hasComma) {
    return parseCommaOnly(clean, sign, decimalPlaces);
  }
  if (hasDot) {
    return parseDotOnly(clean, sign, decimalPlaces);
  }

  return sign + normalizeIntDigits(clean);
}

/**
 * Strips any dangling trailing decimal point (e.g. "10." -> "10") or lone minus ("-" -> "")
 * when an input loses focus or is submitted.
 */
export function finalizeMoneyRaw(raw: string, decimalPlaces?: number): string {
  if (!raw || raw === '-') return '';
  if (decimalPlaces === 0) {
    return parseMoneyInput(raw, { decimalPlaces: 0, allowNegative: raw.startsWith('-') });
  }
  if (raw.endsWith('.')) {
    const withoutDot = raw.slice(0, -1);
    return withoutDot === '-' ? '' : withoutDot;
  }
  return raw;
}

/**
 * Parses a canonical raw string or user-formatted monetary string into a finite number
 * rounded to `decimalPlaces` (or NaN if the string is non-empty and invalid).
 */
export function parseMoneyNumber(
  input: string | number | null | undefined,
  decimalPlaces?: number,
  allowNegative = false,
): number {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) return Number.NaN;
    if (decimalPlaces === 0) return Math.round(input);
    if (decimalPlaces !== undefined && decimalPlaces > 0) {
      return Number(input.toFixed(decimalPlaces));
    }
    return input;
  }
  if (!input || !input.trim()) return 0;

  const raw = parseMoneyInput(input, { decimalPlaces, allowNegative });
  const finalized = finalizeMoneyRaw(raw, decimalPlaces);
  if (!finalized) return Number.NaN;

  const num = Number(finalized);
  if (!Number.isFinite(num)) return Number.NaN;
  if (decimalPlaces === 0) return Math.round(num);
  if (decimalPlaces !== undefined && decimalPlaces > 0) {
    return Number(num.toFixed(decimalPlaces));
  }
  return num;
}

/**
 * Counts significant characters (digits, optional leading '-', and optional decimal ',') up to `endIndex`.
 */
function countSignificantChars(
  str: string,
  endIndex: number,
  includeComma: boolean,
  includeMinus: boolean,
): number {
  let count = 0;
  const limit = Math.min(endIndex, str.length);
  let seenComma = false;
  for (let i = 0; i < limit; i++) {
    const ch = str[i];
    if (ch >= '0' && ch <= '9') {
      count++;
    } else if (includeMinus && ch === '-' && i === 0) {
      count++;
    } else if (includeComma && ch === ',' && !seenComma) {
      seenComma = true;
      count++;
    }
  }
  return count;
}

/**
 * Finds the caret index in `formatted` corresponding to `targetSigCount` significant characters.
 */
function findCursorForSignificantCount(
  formatted: string,
  targetSigCount: number,
  includeComma: boolean,
  includeMinus: boolean,
): number {
  if (targetSigCount <= 0) return 0;
  let count = 0;
  for (let i = 0; i < formatted.length; i++) {
    const ch = formatted[i];
    if (
      (ch >= '0' && ch <= '9') ||
      (includeComma && ch === ',') ||
      (includeMinus && ch === '-' && i === 0)
    ) {
      count++;
    }
    if (count >= targetSigCount) {
      return i + 1;
    }
  }
  return formatted.length;
}

function toNumericOrNull(raw: string, decimalPlaces?: number): number | null {
  const finalized = finalizeMoneyRaw(raw, decimalPlaces);
  if (!finalized) return null;
  const num = Number(finalized);
  if (!Number.isFinite(num)) return null;
  if (decimalPlaces === 0) return Math.round(num);
  if (decimalPlaces !== undefined && decimalPlaces > 0) {
    return Number(num.toFixed(decimalPlaces));
  }
  return num;
}

function computeCommonAffixes(
  prevDisplay: string,
  nextValue: string,
): { lcp: number; removed: string; inserted: string } {
  let lcp = 0;
  const minLen = Math.min(prevDisplay.length, nextValue.length);
  while (lcp < minLen && prevDisplay[lcp] === nextValue[lcp]) {
    lcp++;
  }
  let lcs = 0;
  while (
    lcs < minLen - lcp &&
    prevDisplay[prevDisplay.length - 1 - lcs] === nextValue[nextValue.length - 1 - lcs]
  ) {
    lcs++;
  }
  return {
    lcp,
    removed: prevDisplay.slice(lcp, prevDisplay.length - lcs),
    inserted: nextValue.slice(lcp, nextValue.length - lcs),
  };
}

function applySeparatorDeletion(
  nextValue: string,
  rawCursor: number,
  lcp: number,
  removed: string,
  inserted: string,
  lastKey: string | null,
): { workingNext: string; workingCursor: number } {
  // Special UX: Backspacing or Deleting directly over a thousands-separator dot ('.')
  // Instead of doing nothing (re-inserting the dot), delete the adjacent digit.
  if (removed !== '.' || inserted !== '') {
    return { workingNext: nextValue, workingCursor: rawCursor };
  }
  if (lastKey === 'Delete' && lcp < nextValue.length && /\d/.test(nextValue[lcp])) {
    return {
      workingNext: nextValue.slice(0, lcp) + nextValue.slice(lcp + 1),
      workingCursor: lcp,
    };
  }
  if (lastKey !== 'Delete' && lcp > 0 && /\d/.test(nextValue[lcp - 1])) {
    return {
      workingNext: nextValue.slice(0, lcp - 1) + nextValue.slice(lcp),
      workingCursor: Math.max(0, lcp - 1),
    };
  }
  return { workingNext: nextValue, workingCursor: rawCursor };
}

function parseStatelessLiveResult(
  value: string,
  decimalPlaces: number,
  allowNegative: boolean,
): LiveMoneyEditResult {
  const raw = parseMoneyInput(value, { decimalPlaces, allowNegative });
  const display = formatMoneyInput(raw, decimalPlaces);
  return {
    raw,
    display,
    numeric: toNumericOrNull(raw, decimalPlaces),
    cursor: display.length,
  };
}

function parseLiveZeroDecimalEdit(
  workingNext: string,
  workingCursor: number,
  allowNegative: boolean,
): LiveMoneyEditResult {
  const isNegative = allowNegative && workingNext.trim().startsWith('-');
  const digitsOnly = workingNext.replace(/\D/g, '');

  if (!digitsOnly) {
    const raw = isNegative ? '-' : '';
    return { raw, display: raw, numeric: null, cursor: raw.length };
  }

  const normalizedDigits = digitsOnly.replace(/^0+(?=\d)/, '');
  const leadingZerosStripped = digitsOnly.length - normalizedDigits.length;

  const raw = (isNegative ? '-' : '') + normalizedDigits;
  const display = formatMoneyInput(raw, 0);

  const sigBefore = Math.max(
    0,
    countSignificantChars(workingNext, workingCursor, false, allowNegative) - leadingZerosStripped,
  );
  const cursor = findCursorForSignificantCount(display, sigBefore, false, allowNegative);

  return {
    raw,
    display,
    numeric: toNumericOrNull(raw, 0),
    cursor,
  };
}

function extractLiveDecimalParts(
  cleanChars: string,
  isNegative: boolean,
  decimalPlaces: number,
): { raw: string; autoPrependedZero: boolean; leadingZerosStripped: number } | null {
  const sign = isNegative ? '-' : '';
  const commaIdx = cleanChars.indexOf(',');

  if (commaIdx !== -1) {
    const rawInt = cleanChars.slice(0, commaIdx).replace(/\D/g, '');
    const rawDec = cleanChars.slice(commaIdx + 1).replace(/\D/g, '');
    const clampedDec = clampDecimalDigits(rawDec, decimalPlaces);

    let normalizedInt = rawInt.replace(/^0+(?=\d)/, '');
    const leadingZerosStripped = rawInt.length - normalizedInt.length;
    let autoPrependedZero = false;
    if (!normalizedInt) {
      normalizedInt = '0';
      autoPrependedZero = rawInt.length === 0;
    }

    return {
      raw: sign + normalizedInt + '.' + clampedDec,
      autoPrependedZero,
      leadingZerosStripped,
    };
  }

  const rawInt = cleanChars.replace(/\D/g, '');
  if (!rawInt) {
    return null;
  }
  const normalizedInt = rawInt.replace(/^0+(?=\d)/, '');
  return {
    raw: sign + normalizedInt,
    autoPrependedZero: false,
    leadingZerosStripped: rawInt.length - normalizedInt.length,
  };
}

function computeLiveDecimalCursor(params: {
  effectiveNext: string;
  workingCursor: number;
  display: string;
  allowNegative: boolean;
  autoPrependedZero: boolean;
  leadingZerosStripped: number;
  ignoredExtraDot: boolean;
}): number {
  const {
    effectiveNext,
    workingCursor,
    display,
    allowNegative,
    autoPrependedZero,
    leadingZerosStripped,
    ignoredExtraDot,
  } = params;
  let sigBefore = countSignificantChars(effectiveNext, workingCursor, true, allowNegative);
  if (!ignoredExtraDot) {
    if (autoPrependedZero && sigBefore > 0) {
      // e.g. user typed "," or "." on empty input -> became "0," -> caret should sit after ","
      sigBefore += 1;
    } else if (leadingZerosStripped > 0) {
      sigBefore = Math.max(0, sigBefore - leadingZerosStripped);
    }
  }
  return findCursorForSignificantCount(display, sigBefore, true, allowNegative);
}

/**
 * Context-aware live edit processor for controlled money inputs.
 *
 * By comparing `nextValue` against `prevDisplay` using common-prefix / common-suffix diff,
 * this distinguishes:
 * - Deleting/backspacing inside a formatted number ("1.000" -> "1.00" => "100", NEVER "1,00"!)
 * - Backspacing or forward-deleting a thousands separator dot ("12.|345" -> "1.345")
 * - Typing digits into a formatted number ("1.000" -> "1.0000" => "10.000")
 * - Explicitly typing ',' or numpad '.' in a decimal currency ("1.500." => "1.500,")
 * - Pasting or programmatic replacement ("150.50", "1,234.56", "₲ 1.500.000")
 *
 * Also returns the exact caret position inside the reformatted `display` string.
 */
export function parseLiveMoneyEdit(
  nextValue: string,
  prevDisplay: string,
  options: LiveMoneyEditOptions = {},
): LiveMoneyEditResult {
  const {
    decimalPlaces = 0,
    allowNegative = false,
    isPaste = false,
    selectionStart = null,
    lastKey = null,
  } = options;

  if (!nextValue) {
    return { raw: '', display: '', numeric: null, cursor: 0 };
  }

  if (isPaste) {
    return parseStatelessLiveResult(nextValue, decimalPlaces, allowNegative);
  }

  const rawCursor = selectionStart ?? nextValue.length;
  const { lcp, removed, inserted } = computeCommonAffixes(prevDisplay, nextValue);
  const { workingNext, workingCursor } = applySeparatorDeletion(
    nextValue,
    rawCursor,
    lcp,
    removed,
    inserted,
    lastKey,
  );

  // Handle multi-character paste/replacement like "1.500.000,00" or fireEvent.change("150.50")
  if (inserted.length > 1 && (inserted.includes('.') || inserted.includes(','))) {
    return parseStatelessLiveResult(workingNext, decimalPlaces, allowNegative);
  }

  // Zero-decimal currencies (PYG): strip all dots/commas unconditionally
  if (decimalPlaces === 0) {
    return parseLiveZeroDecimalEdit(workingNext, workingCursor, allowNegative);
  }

  // Single-character or live interactive edit in a decimal currency:
  // If the user explicitly typed '.' when no comma existed yet, convert THAT inserted '.' to ','.
  let effectiveNext = workingNext;
  let insertedDecimalFromDot = false;

  if (inserted === '.' && !prevDisplay.includes(',')) {
    effectiveNext = workingNext.slice(0, lcp) + ',' + workingNext.slice(lcp + 1);
    insertedDecimalFromDot = true;
  }

  // In live es-PY editing, all remaining dots are ALWAYS thousands separators, and ',' is the decimal separator.
  const isNegative = allowNegative && effectiveNext.trim().startsWith('-');
  const cleanChars = effectiveNext.replace(/\./g, '').replace(/[^\d,]/g, '');
  const extracted = extractLiveDecimalParts(cleanChars, isNegative, decimalPlaces);

  if (!extracted) {
    const raw = isNegative ? '-' : '';
    return { raw, display: raw, numeric: null, cursor: raw.length };
  }

  const { raw, autoPrependedZero, leadingZerosStripped } = extracted;
  const display = formatMoneyInput(raw, decimalPlaces);

  const cursor = computeLiveDecimalCursor({
    effectiveNext,
    workingCursor,
    display,
    allowNegative,
    autoPrependedZero,
    leadingZerosStripped,
    ignoredExtraDot: !insertedDecimalFromDot && inserted === '.' && prevDisplay.includes(','),
  });

  return {
    raw,
    display,
    numeric: toNumericOrNull(raw, decimalPlaces),
    cursor,
  };
}
