'use client';

import { useState, useCallback, useRef, useEffect, useLayoutEffect } from 'react';
import {
  finalizeMoneyRaw,
  formatIntegerDigits,
  formatMoneyInput,
  parseLiveMoneyEdit,
  parseMoneyNumber,
} from '@sistema-contable/shared';

/**
 * Formats a numeric value into a Guaraníes string with dot thousand separators (0 decimals).
 * Example: 1500000 -> "1.500.000"
 */
export function formatGuarani(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string') {
    const digits = value.replace(/\D/g, '');
    return digits ? formatIntegerDigits(digits) : '';
  }
  if (!Number.isFinite(value)) return '';
  return formatMoneyInput(Math.round(value), 0);
}

/**
 * Parses a formatted Guaraníes string into a pure integer number.
 * Example: "1.500.000" -> 1500000
 */
export function parseGuarani(str: string | null | undefined): number {
  if (!str) return 0;
  const parsed = parseMoneyNumber(str, 0, false);
  return Number.isFinite(parsed) ? parsed : 0;
}

export interface UseCurrencyInputOptions {
  value?: number;
  defaultValue?: number;
  onChange?: (value: number) => void;
  min?: number;
  max?: number;
  allowEmpty?: boolean;
  decimalPlaces?: number;
}

export interface UseCurrencyInputResult {
  numericValue: number;
  displayValue: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  handleChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleBlur: () => void;
  setValue: (value: number) => void;
  inputProps: {
    ref: React.RefObject<HTMLInputElement | null>;
    value: string;
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
    onBlur: () => void;
    inputMode: 'numeric' | 'decimal';
    type: 'text';
  };
}

/**
 * Hook for smooth numeric currency input mask for Guaraníes (₲).
 * Features:
 * - 0 decimal places, dot (.) thousands separator.
 * - Smooth typing experience with cursor position preservation (no jumping/leaping).
 * - Works in controlled and uncontrolled modes.
 * - Native numeric keypad support (`inputMode="numeric"`).
 */
export function useCurrencyInput(options: UseCurrencyInputOptions = {}): UseCurrencyInputResult {
  const {
    value: controlledValue,
    defaultValue = 0,
    onChange: externalOnChange,
    min,
    max,
    allowEmpty = false,
    decimalPlaces = 0,
  } = options;

  const isControlled = controlledValue !== undefined;
  const [internalValue, setInternalValue] = useState<number>(
    isControlled ? (controlledValue ?? 0) : defaultValue,
  );
  const [isEditingEmpty, setIsEditingEmpty] = useState<boolean>(
    allowEmpty && (isControlled ? controlledValue === 0 : defaultValue === 0),
  );
  const [draftRaw, setDraftRaw] = useState<string | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const cursorPositionRef = useRef<number | null>(null);

  const currentNumeric = isControlled ? (controlledValue ?? 0) : internalValue;

  const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

  useIsomorphicLayoutEffect(() => {
    if (cursorPositionRef.current !== null && inputRef.current) {
      const pos = Math.max(0, Math.min(cursorPositionRef.current, inputRef.current.value.length));
      inputRef.current.setSelectionRange(pos, pos);
      cursorPositionRef.current = null;
    }
  });

  let displayValue: string;
  if (isEditingEmpty && allowEmpty && currentNumeric === 0) {
    displayValue = '';
  } else if (
    draftRaw !== null &&
    parseMoneyNumber(draftRaw, decimalPlaces, false) === currentNumeric
  ) {
    displayValue = formatMoneyInput(draftRaw, decimalPlaces);
  } else {
    displayValue = formatMoneyInput(currentNumeric, decimalPlaces);
  }

  const updateValue = useCallback(
    (
      nextNumeric: number,
      newCursorPos: number | null,
      isEmptyInput = false,
      nextDraftRaw: string | null = null,
    ) => {
      let constrained = nextNumeric;
      if (min !== undefined && constrained < min) constrained = min;
      if (max !== undefined && constrained > max) constrained = max;

      cursorPositionRef.current = newCursorPos;
      setIsEditingEmpty(isEmptyInput);
      setDraftRaw(constrained === nextNumeric ? nextDraftRaw : null);

      if (!isControlled) {
        setInternalValue(constrained);
      }
      if (externalOnChange) {
        externalOnChange(constrained);
      }
    },
    [isControlled, externalOnChange, min, max],
  );

  const handleChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const input = e.currentTarget;
      const result = parseLiveMoneyEdit(input.value, displayValue, {
        decimalPlaces,
        allowNegative: false,
        selectionStart: input.selectionStart,
      });

      if (!result.raw) {
        updateValue(0, 0, true, null);
        return;
      }

      updateValue(result.numeric ?? 0, result.cursor, false, result.raw);
    },
    [displayValue, decimalPlaces, updateValue],
  );

  const handleBlur = useCallback(() => {
    setIsEditingEmpty(false);
    if (draftRaw !== null) {
      const finalized = finalizeMoneyRaw(draftRaw, decimalPlaces);
      setDraftRaw(null);
      if (finalized !== draftRaw && externalOnChange) {
        const num = parseMoneyNumber(finalized, decimalPlaces, false);
        externalOnChange(Number.isFinite(num) ? num : 0);
      }
    }
  }, [draftRaw, decimalPlaces, externalOnChange]);

  const setValueDirectly = useCallback(
    (val: number) => {
      updateValue(val, null, false, null);
    },
    [updateValue],
  );

  return {
    numericValue: currentNumeric,
    displayValue,
    inputRef,
    handleChange,
    handleBlur,
    setValue: setValueDirectly,
    inputProps: {
      ref: inputRef,
      value: displayValue,
      onChange: handleChange,
      onBlur: handleBlur,
      inputMode: decimalPlaces === 0 ? 'numeric' : 'decimal',
      type: 'text',
    },
  };
}
