import {
  finalizeMoneyRaw,
  formatIntegerDigits,
  formatMoneyInput,
  parseLiveMoneyEdit,
  parseMoneyInput,
  parseMoneyNumber,
} from '@sistema-contable/shared';
import { formatInputDisplay, parseInputRaw } from '../lib/utils';
import {
  formatAmountInput,
  normalizeAmountInput,
  parseNumericInput,
} from '../components/commitments/commitment-ui';

describe('parseInputRaw & formatInputDisplay', () => {
  test('handles typing millions in Guaraníes (decimalPlaces = 0) without creating comma decimals', () => {
    let raw = '';
    const digits = ['1', '0', '0', '0', '0', '0', '0'];
    const expectedDisplays = ['1', '10', '100', '1.000', '10.000', '100.000', '1.000.000'];

    digits.forEach((digit, idx) => {
      const simulatedInput = formatInputDisplay(raw, 0) + digit;
      raw = parseInputRaw(simulatedInput, 0);
      expect(formatInputDisplay(raw, 0)).toBe(expectedDisplays[idx]);
    });

    expect(raw).toBe('1000000');
  });

  test('never treats dots or commas as decimals when decimalPlaces = 0', () => {
    expect(parseInputRaw('1.0000', 0)).toBe('10000');
    expect(parseInputRaw('1.00', 0)).toBe('100');
    expect(parseInputRaw('1,500', 0)).toBe('1500');
    expect(parseInputRaw('1.500.000', 0)).toBe('1500000');
    expect(parseInputRaw('-250.000', 0)).toBe('-250000');
  });

  test('treats 3+ digits after a single dot as thousands separator even without decimalPlaces', () => {
    expect(parseInputRaw('5.000')).toBe('5000');
    expect(parseInputRaw('1.0000')).toBe('10000');
    expect(parseInputRaw('12.3456')).toBe('123456');
    expect(parseInputRaw('1.000.000')).toBe('1000000');
  });

  test('still supports comma decimals and trailing comma for decimal currencies', () => {
    expect(parseInputRaw('1.500,50', 2)).toBe('1500.50');
    expect(formatInputDisplay('1500.50', 2)).toBe('1.500,50');
    expect(parseInputRaw('12,5', 2)).toBe('12.5');
    expect(parseInputRaw('12,', 2)).toBe('12.');
    expect(formatInputDisplay('12.', 2)).toBe('12,');
    expect(parseInputRaw('12,3456', 2)).toBe('12.34');
  });

  test('handles DB decimal strings safely for zero-decimal currencies (PYG)', () => {
    expect(formatMoneyInput('1500000.00', 0)).toBe('1.500.000');
    expect(formatMoneyInput(1500000, 0)).toBe('1.500.000');
    expect(formatIntegerDigits('12345678901234567890')).toBe('12.345.678.901.234.567.890');
  });

  test('parses clipboard pastes in es-PY, US, and currency-prefixed formats', () => {
    expect(parseMoneyInput('₲ 1.500.000', { decimalPlaces: 0 })).toBe('1500000');
    expect(parseMoneyInput('1.500.000,00', { decimalPlaces: 0 })).toBe('1500000');
    expect(parseMoneyInput('1,500,000', { decimalPlaces: 0 })).toBe('1500000');
    expect(parseMoneyInput('u$s 1.234,50', { decimalPlaces: 2 })).toBe('1234.50');
    expect(parseMoneyInput('$1,234.56', { decimalPlaces: 2 })).toBe('1234.56');
    expect(parseMoneyInput('1,500,000', { decimalPlaces: 2 })).toBe('1500000');
  });
});

describe('parseLiveMoneyEdit (live typing, backspacing, and cursor preservation)', () => {
  test('typing and backspacing millions in Guaraníes never produces commas', () => {
    let display = '';
    const typed = ['1', '5', '0', '0', '0', '0', '0', '0'];
    const expectedUp = ['1', '15', '150', '1.500', '15.000', '150.000', '1.500.000', '15.000.000'];

    typed.forEach((ch, idx) => {
      const next = display + ch;
      const res = parseLiveMoneyEdit(next, display, {
        decimalPlaces: 0,
        selectionStart: next.length,
      });
      display = res.display;
      expect(display).toBe(expectedUp[idx]);
      expect(display).not.toContain(',');
    });

    // Backspace all the way down to empty string
    const expectedDown = ['1.500.000', '150.000', '15.000', '1.500', '150', '15', '1', ''];
    expectedDown.forEach((expected) => {
      const next = display.slice(0, -1);
      const res = parseLiveMoneyEdit(next, display, {
        decimalPlaces: 0,
        selectionStart: next.length,
        lastKey: 'Backspace',
      });
      display = res.display;
      expect(display).toBe(expected);
      expect(display).not.toContain(',');
    });
  });

  test('backspacing "1.000" in USD (decimalPlaces = 2) yields "100", NEVER "1,00"', () => {
    const res1 = parseLiveMoneyEdit('1.00', '1.000', {
      decimalPlaces: 2,
      selectionStart: 4,
      lastKey: 'Backspace',
    });
    expect(res1.raw).toBe('100');
    expect(res1.display).toBe('100');
    expect(res1.numeric).toBe(100);

    // Deleting a middle slice from "1.000.000" -> "1.00" yields "100", NOT "1,00"
    const res2 = parseLiveMoneyEdit('1.00', '1.000.000', {
      decimalPlaces: 2,
      selectionStart: 4,
      lastKey: 'Backspace',
    });
    expect(res2.raw).toBe('100');
    expect(res2.display).toBe('100');

    // Replacing selected "00" in "1.000" with "5" -> "1.50" yields "150", NOT "1,50"
    const res3 = parseLiveMoneyEdit('1.50', '1.000', {
      decimalPlaces: 2,
      selectionStart: 3,
    });
    expect(res3.raw).toBe('150');
    expect(res3.display).toBe('150');
  });

  test('supports both comma and numpad dot to enter decimals in USD/EUR/BRL/ARS/MXN', () => {
    // Using comma
    let res = parseLiveMoneyEdit('1.500,', '1.500', { decimalPlaces: 2, selectionStart: 6 });
    expect(res.raw).toBe('1500.');
    expect(res.display).toBe('1.500,');
    expect(res.cursor).toBe(6);

    res = parseLiveMoneyEdit('1.500,0', '1.500,', { decimalPlaces: 2, selectionStart: 7 });
    expect(res.raw).toBe('1500.0');
    expect(res.display).toBe('1.500,0');

    res = parseLiveMoneyEdit('1.500,05', '1.500,0', { decimalPlaces: 2, selectionStart: 8 });
    expect(res.raw).toBe('1500.05');
    expect(res.display).toBe('1.500,05');
    expect(res.numeric).toBeCloseTo(1500.05, 5);

    // 3rd decimal digit is clamped
    res = parseLiveMoneyEdit('1.500,059', '1.500,05', { decimalPlaces: 2, selectionStart: 9 });
    expect(res.raw).toBe('1500.05');
    expect(res.display).toBe('1.500,05');

    // Using numpad dot on "1.500" -> converts newly inserted '.' to ','
    res = parseLiveMoneyEdit('1.500.', '1.500', { decimalPlaces: 2, selectionStart: 6 });
    expect(res.raw).toBe('1500.');
    expect(res.display).toBe('1.500,');
    expect(res.cursor).toBe(6);

    // Starting with ',' or '.' on empty input prepends '0'
    res = parseLiveMoneyEdit(',', '', { decimalPlaces: 2, selectionStart: 1 });
    expect(res.raw).toBe('0.');
    expect(res.display).toBe('0,');
    expect(res.cursor).toBe(2);
  });

  test('handles backspacing and forward-deleting directly over a thousands separator dot', () => {
    // "12.|345" + Backspace -> browser gives "12345" -> removes '2' -> "1.345"
    const bs = parseLiveMoneyEdit('12345', '12.345', {
      decimalPlaces: 0,
      selectionStart: 2,
      lastKey: 'Backspace',
    });
    expect(bs.raw).toBe('1345');
    expect(bs.display).toBe('1.345');
    expect(bs.cursor).toBe(1);

    // "12|.345" + Delete -> browser gives "12345" -> removes '3' -> "1.245"
    const del = parseLiveMoneyEdit('12345', '12.345', {
      decimalPlaces: 0,
      selectionStart: 2,
      lastKey: 'Delete',
    });
    expect(del.raw).toBe('1245');
    expect(del.display).toBe('1.245');
    expect(del.cursor).toBe(3);
  });

  test('preserves cursor position when inserting a digit in the middle of a large number', () => {
    // "1|00.000" -> type "5" -> browser gives "1500.000" with cursor at 2 -> display "1.500.000" with cursor at 3 ("1.5|00.000")
    const res = parseLiveMoneyEdit('1500.000', '100.000', {
      decimalPlaces: 0,
      selectionStart: 2,
    });
    expect(res.raw).toBe('1500000');
    expect(res.display).toBe('1.500.000');
    expect(res.cursor).toBe(3);
  });

  test('finalizeMoneyRaw and parseMoneyNumber clean up trailing decimal separators', () => {
    expect(finalizeMoneyRaw('10.', 2)).toBe('10');
    expect(finalizeMoneyRaw('-', 2)).toBe('');
    expect(parseMoneyNumber('1.500,50', 2)).toBe(1500.5);
    expect(parseMoneyNumber('1.500.000', 0)).toBe(1500000);
  });
});

describe('commitment-ui helpers regression (decimal currencies)', () => {
  test('formatAmountInput and parseNumericInput preserve JS decimals instead of multiplying by 10x', () => {
    expect(formatAmountInput(150.5, 2)).toBe('150,5');
    expect(formatAmountInput('150.5', 2)).toBe('150,5');
    expect(formatAmountInput(1234.56, 2)).toBe('1.234,56');
    expect(parseNumericInput('150.5', 2)).toBe(150.5);
    expect(parseNumericInput('1.500,50', 2)).toBe(1500.5);
    expect(normalizeAmountInput('1.500.000', 0)).toBe('1500000');
  });
});
