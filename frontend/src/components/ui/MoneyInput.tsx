'use client';

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  finalizeMoneyRaw,
  formatMoneyInput,
  parseLiveMoneyEdit,
  parseMoneyNumber,
} from '@sistema-contable/shared';
import { cn } from '../../lib/utils';

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export interface MoneyInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type' | 'inputMode'
> {
  /**
   * Canonical raw string (dot = decimal separator, e.g. "", "1500000", "1500.50", "10.")
   * or numeric value.
   */
  value: string | number | null | undefined;
  /**
   * Invoked on every valid edit with:
   * - `raw`: canonical raw string (dot decimals, no thousands separators)
   * - `numeric`: parsed finite number rounded to `decimalPlaces`, or `null` when empty / lone '-'
   */
  onValueChange: (raw: string, numeric: number | null) => void;
  /** Number of decimal places for the active currency (0 for PYG, 2 for USD/EUR/BRL/ARS/MXN). */
  decimalPlaces?: number;
  /** Whether negative amounts (leading '-') are permitted. Default: false. */
  allowNegative?: boolean;
  /** Optional explicit inputMode override. Defaults to 'numeric' for 0 decimals, 'decimal' otherwise. */
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  /** Optional currency symbol prefix rendered inside a relative wrapper. */
  currencySymbol?: string;
  /** Optional className for the outer wrapper when `currencySymbol` is provided. */
  wrapperClassName?: string;
  /** Optional className for the currency symbol prefix span. */
  symbolClassName?: string;
}

function toCanonicalPropString(
  val: string | number | null | undefined,
  decimalPlaces: number,
): string {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '';
    if (decimalPlaces === 0) return String(Math.round(val));
    return String(val);
  }
  return val;
}

type MoneyInputValue = string | number | null | undefined;

function resolveEffectiveRaw(
  value: MoneyInputValue,
  draftRaw: string | null,
  decimalPlaces: number,
  allowNegative: boolean,
  isFocused: boolean,
): string {
  const propCanonical = toCanonicalPropString(value, decimalPlaces);
  if (draftRaw === null) return propCanonical;

  if (typeof value === 'string') {
    return value === '' && allowNegative && draftRaw === '-' && isFocused ? '-' : value;
  }
  if (typeof value === 'number') {
    const draftNum = parseMoneyNumber(draftRaw, decimalPlaces, allowNegative);
    const matchesNumber = Number.isFinite(draftNum) && draftNum === value;
    const isLeadingMinus = allowNegative && draftRaw === '-' && value === 0 && isFocused;
    return matchesNumber || isLeadingMinus ? draftRaw : propCanonical;
  }
  if (allowNegative && draftRaw === '-' && isFocused) {
    return '-';
  }
  return propCanonical;
}

/**
 * Multi-currency monetary input component for ContaWave.
 *
 * Guarantees:
 * - Zero-decimal currencies (PYG): never creates commas or decimals when typing/deleting millions.
 * - Decimal currencies (USD, EUR, BRL, ARS, MXN): dot thousands, comma decimals, supports both ','
 *   and numpad '.' for entering decimals, preserves trailing ',' and fractional zeros while typing,
 *   and never misinterprets backspaced thousands dots as decimal commas ("1.000" -> "100", NOT "1,00").
 * - Smooth mid-string editing with cursor position preservation and smart separator deletion.
 * - Handles clipboard pastes in es-PY, US, or currency-prefixed formats.
 */
export const MoneyInput = React.forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  {
    value,
    onValueChange,
    decimalPlaces = 0,
    allowNegative = false,
    inputMode,
    currencySymbol,
    wrapperClassName,
    symbolClassName,
    className,
    placeholder,
    onBlur,
    onKeyDown,
    onPaste,
    ...rest
  },
  forwardedRef,
) {
  const internalRef = useRef<HTMLInputElement | null>(null);
  const cursorRef = useRef<number | null>(null);
  const isPasteRef = useRef<boolean>(false);
  const lastKeyRef = useRef<string | null>(null);

  // Preserves intermediate editing states ("10.", "10.0", "10.50", "-") when the parent stores a `number`
  const [draftRaw, setDraftRaw] = useState<string | null>(null);
  const [isFocused, setIsFocused] = useState<boolean>(false);

  // Reset local draft when currency precision changes
  useEffect(() => {
    setDraftRaw(null);
  }, [decimalPlaces]);

  const setRefs = useCallback(
    (node: HTMLInputElement | null) => {
      internalRef.current = node;
      if (typeof forwardedRef === 'function') {
        forwardedRef(node);
      } else if (forwardedRef) {
        forwardedRef.current = node;
      }
    },
    [forwardedRef],
  );

  const effectiveRaw = resolveEffectiveRaw(
    value,
    draftRaw,
    decimalPlaces,
    allowNegative,
    isFocused,
  );

  const displayValue = formatMoneyInput(effectiveRaw, decimalPlaces);

  // Restore caret position synchronously after DOM update to prevent cursor jumping
  useIsomorphicLayoutEffect(() => {
    const el = internalRef.current;
    if (cursorRef.current !== null && el) {
      if (typeof document !== 'undefined' && document.activeElement === el) {
        const clampedPos = Math.max(0, Math.min(cursorRef.current, el.value.length));
        try {
          el.setSelectionRange(clampedPos, clampedPos);
        } catch {
          // Ignore selection errors on unsupported environments
        }
      }
      cursorRef.current = null;
    }
  });

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      lastKeyRef.current = e.key;
      onKeyDown?.(e);
    },
    [onKeyDown],
  );

  const handlePaste = useCallback(
    (e: React.ClipboardEvent<HTMLInputElement>) => {
      isPasteRef.current = true;
      onPaste?.(e);
    },
    [onPaste],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const isPaste = isPasteRef.current;
      isPasteRef.current = false;
      const lastKey = lastKeyRef.current;
      lastKeyRef.current = null;

      const result = parseLiveMoneyEdit(e.target.value, displayValue, {
        decimalPlaces,
        allowNegative,
        isPaste,
        selectionStart: e.target.selectionStart,
        lastKey,
      });

      cursorRef.current = result.cursor;
      setDraftRaw(result.raw);
      onValueChange(result.raw, result.numeric);
    },
    [displayValue, decimalPlaces, allowNegative, onValueChange],
  );

  const handleFocus = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      setIsFocused(true);
      rest.onFocus?.(e);
    },
    [rest],
  );

  const handleBlur = useCallback(
    (e: React.FocusEvent<HTMLInputElement>) => {
      setIsFocused(false);
      setDraftRaw(null);

      const finalized = finalizeMoneyRaw(effectiveRaw, decimalPlaces);
      if (finalized !== effectiveRaw) {
        const num = finalized ? parseMoneyNumber(finalized, decimalPlaces, allowNegative) : null;
        onValueChange(finalized, num !== null && Number.isFinite(num) ? num : null);
      }

      onBlur?.(e);
    },
    [effectiveRaw, decimalPlaces, allowNegative, onValueChange, onBlur],
  );

  const resolvedInputMode = inputMode ?? (decimalPlaces === 0 ? 'numeric' : 'decimal');
  const resolvedPlaceholder = placeholder ?? (decimalPlaces === 0 ? '0' : '0,00');

  const inputElement = (
    <input
      {...rest}
      ref={setRefs}
      type="text"
      inputMode={resolvedInputMode}
      placeholder={resolvedPlaceholder}
      value={displayValue}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={cn('tabular-nums', className)}
    />
  );

  if (currencySymbol !== undefined) {
    return (
      <div className={cn('relative flex items-center', wrapperClassName)}>
        <span
          className={cn(
            'absolute left-3 text-xs font-semibold text-muted-foreground pointer-events-none select-none',
            symbolClassName,
          )}
        >
          {currencySymbol}
        </span>
        {inputElement}
      </div>
    );
  }

  return inputElement;
});
