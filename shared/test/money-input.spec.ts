import {
  finalizeMoneyRaw,
  formatIntegerDigits,
  formatMoneyInput,
  parseLiveMoneyEdit,
  parseMoneyInput,
  parseMoneyNumber,
} from '@sistema-contable/shared';

describe('money-input utilities', () => {
  describe('formatIntegerDigits', () => {
    it('formats empty or non-digit strings as empty', () => {
      expect(formatIntegerDigits('')).toBe('');
      expect(formatIntegerDigits('abc')).toBe('');
    });

    it('strips leading zeros and groups digits by thousands with dots', () => {
      expect(formatIntegerDigits('0')).toBe('0');
      expect(formatIntegerDigits('000')).toBe('0');
      expect(formatIntegerDigits('00123')).toBe('123');
      expect(formatIntegerDigits('1234')).toBe('1.234');
      expect(formatIntegerDigits('1500000')).toBe('1.500.000');
      expect(formatIntegerDigits('12a34b567')).toBe('1.234.567');
    });
  });

  describe('formatMoneyInput', () => {
    it('returns empty string for null, undefined, empty, whitespace, or non-finite numbers', () => {
      expect(formatMoneyInput(null, 0)).toBe('');
      expect(formatMoneyInput(undefined, 2)).toBe('');
      expect(formatMoneyInput('', 2)).toBe('');
      expect(formatMoneyInput('   ', 2)).toBe('');
      expect(formatMoneyInput(Number.NaN, 2)).toBe('');
      expect(formatMoneyInput(Number.POSITIVE_INFINITY, 0)).toBe('');
    });

    it('handles lone minus sign and non-digit signed strings', () => {
      expect(formatMoneyInput('-', 2)).toBe('-');
      expect(formatMoneyInput('-abc', 2)).toBe('-');
      expect(formatMoneyInput('-abc', 0)).toBe('-');
      expect(formatMoneyInput('abc', 0)).toBe('');
    });

    it('formats zero-decimal currency values without creating decimal parts', () => {
      expect(formatMoneyInput(1500000, 0)).toBe('1.500.000');
      expect(formatMoneyInput(1500000.6, 0)).toBe('1.500.001');
      expect(formatMoneyInput('1500000.00', 0)).toBe('1.500.000');
      expect(formatMoneyInput('-2500.00', 0)).toBe('-2.500');
      expect(formatMoneyInput('-0.2', 0)).toBe('0');
      expect(formatMoneyInput('1500000', 0)).toBe('1.500.000');
    });

    it('formats decimal currency values in es-PY style', () => {
      expect(formatMoneyInput(1500.5, 2)).toBe('1.500,5');
      expect(formatMoneyInput(100, 2)).toBe('100');
      expect(formatMoneyInput(1.005, 2)).toBe('1');
      expect(formatMoneyInput(1.006, 2)).toBe('1,01');
      expect(formatMoneyInput(0.0, 2)).toBe('0');
      expect(formatMoneyInput('1500.50', 2)).toBe('1.500,50');
      expect(formatMoneyInput('1500.567', 2)).toBe('1.500,56');
      expect(formatMoneyInput('1500.', 2)).toBe('1.500,');
      expect(formatMoneyInput('.5', 2)).toBe('0,5');
      expect(formatMoneyInput('-250.5', 2)).toBe('-250,5');
      expect(formatMoneyInput(1234.5)).toBe('1.234,5');
      expect(formatMoneyInput('1234')).toBe('1.234');
    });
  });

  describe('parseMoneyInput', () => {
    it('handles empty, whitespace, lone minus, and symbol-only inputs', () => {
      expect(parseMoneyInput('')).toBe('');
      expect(parseMoneyInput('   ')).toBe('');
      expect(parseMoneyInput('-', { allowNegative: true })).toBe('-');
      expect(parseMoneyInput('-', { allowNegative: false })).toBe('');
      expect(parseMoneyInput('₲ ', { decimalPlaces: 2 })).toBe('');
      expect(parseMoneyInput('-₲ ', { decimalPlaces: 2, allowNegative: true })).toBe('-');
    });

    it('parses zero-decimal currencies stripping separators or trailing 2-digit decimals', () => {
      expect(parseMoneyInput('₲ 1.500.000', { decimalPlaces: 0 })).toBe('1500000');
      expect(parseMoneyInput('1.500.000,00', { decimalPlaces: 0 })).toBe('1500000');
      expect(parseMoneyInput('1,500,000.00', { decimalPlaces: 0 })).toBe('1500000');
      expect(parseMoneyInput('1.500.000,123', { decimalPlaces: 0 })).toBe('1500000123');
      expect(parseMoneyInput('-1.250', { decimalPlaces: 0, allowNegative: true })).toBe('-1250');
      expect(parseMoneyInput('abc', { decimalPlaces: 0 })).toBe('');
    });

    it('parses both comma and dot using last separator as decimal', () => {
      expect(parseMoneyInput('$ 1.234,50', { decimalPlaces: 2 })).toBe('1234.50');
      expect(parseMoneyInput('1,234.56', { decimalPlaces: 2 })).toBe('1234.56');
      expect(parseMoneyInput(',.5', { decimalPlaces: 2 })).toBe('0.5');
    });

    it('parses comma-only strings accurately', () => {
      expect(parseMoneyInput('1,500,000', { decimalPlaces: 2 })).toBe('1500000');
      expect(parseMoneyInput('10,', { decimalPlaces: 2 })).toBe('10.');
      expect(parseMoneyInput(',75', { decimalPlaces: 2 })).toBe('0.75');
      expect(parseMoneyInput('123,456', { decimalPlaces: 2 })).toBe('123.45');
    });

    it('parses dot-only strings distinguishing thousands from decimals', () => {
      expect(parseMoneyInput('1.000.000', { decimalPlaces: 2 })).toBe('1000000');
      expect(parseMoneyInput('5.000', { decimalPlaces: 2 })).toBe('5000');
      expect(parseMoneyInput('150.50', { decimalPlaces: 2 })).toBe('150.50');
      expect(parseMoneyInput('.5', { decimalPlaces: 2 })).toBe('0.5');
      expect(parseMoneyInput('123.456')).toBe('123456');
      expect(parseMoneyInput('123.45')).toBe('123.45');
      expect(parseMoneyInput('12345', { decimalPlaces: 2 })).toBe('12345');
    });
  });

  describe('finalizeMoneyRaw', () => {
    it('removes dangling decimal points and lone minus signs', () => {
      expect(finalizeMoneyRaw('')).toBe('');
      expect(finalizeMoneyRaw('-')).toBe('');
      expect(finalizeMoneyRaw('-.')).toBe('');
      expect(finalizeMoneyRaw('10.', 2)).toBe('10');
      expect(finalizeMoneyRaw('10.50', 2)).toBe('10.50');
      expect(finalizeMoneyRaw('1.500', 0)).toBe('1500');
      expect(finalizeMoneyRaw('-1.500', 0)).toBe('-1500');
    });
  });

  describe('parseMoneyNumber', () => {
    it('handles numeric inputs including non-finite values and rounding', () => {
      expect(Number.isNaN(parseMoneyNumber(Number.NaN, 2))).toBe(true);
      expect(parseMoneyNumber(1234.6, 0)).toBe(1235);
      expect(parseMoneyNumber(12.345, 2)).toBeCloseTo(12.35, 4);
      expect(parseMoneyNumber(12.345)).toBeCloseTo(12.345, 4);
    });

    it('handles empty, invalid, and formatted string inputs', () => {
      expect(parseMoneyNumber('', 2)).toBe(0);
      expect(parseMoneyNumber(null, 2)).toBe(0);
      expect(parseMoneyNumber('   ', 2)).toBe(0);
      expect(Number.isNaN(parseMoneyNumber('abc', 2))).toBe(true);
      expect(parseMoneyNumber('₲ 1.500.000', 0)).toBe(1500000);
      expect(parseMoneyNumber('1.234,56', 2)).toBeCloseTo(1234.56, 4);
      expect(parseMoneyNumber('-250,5', 2, true)).toBe(-250.5);
      expect(parseMoneyNumber('10.', 2)).toBe(10);
      expect(parseMoneyNumber('1500.25')).toBe(1500.25);
    });
  });

  describe('parseLiveMoneyEdit', () => {
    it('resets when cleared to empty string', () => {
      expect(parseLiveMoneyEdit('', '1.000', { decimalPlaces: 0 })).toEqual({
        raw: '',
        display: '',
        numeric: null,
        cursor: 0,
      });
    });

    it('uses stateless parsing for clipboard paste and multi-char separator insertion', () => {
      expect(parseLiveMoneyEdit('1.500.000,50', '', { decimalPlaces: 2, isPaste: true })).toEqual({
        raw: '1500000.50',
        display: '1.500.000,50',
        numeric: 1500000.5,
        cursor: 12,
      });

      expect(parseLiveMoneyEdit('150.50', '', { decimalPlaces: 2 })).toEqual({
        raw: '150.50',
        display: '150,50',
        numeric: 150.5,
        cursor: 6,
      });
    });

    it('handles zero-decimal live typing, leading zeros, and lone minus', () => {
      expect(parseLiveMoneyEdit('-', '', { decimalPlaces: 0, allowNegative: true })).toEqual({
        raw: '-',
        display: '-',
        numeric: null,
        cursor: 1,
      });

      expect(parseLiveMoneyEdit('00123', '0012', { decimalPlaces: 0, selectionStart: 5 })).toEqual({
        raw: '123',
        display: '123',
        numeric: 123,
        cursor: 3,
      });

      expect(
        parseLiveMoneyEdit('1.0000', '1.000', { decimalPlaces: 0, selectionStart: 6 }),
      ).toEqual({
        raw: '10000',
        display: '10.000',
        numeric: 10000,
        cursor: 6,
      });

      expect(parseLiveMoneyEdit('1.00', '1.000', { decimalPlaces: 0, selectionStart: 4 })).toEqual({
        raw: '100',
        display: '100',
        numeric: 100,
        cursor: 3,
      });
    });

    it('supports backspacing and deleting over a thousands separator dot', () => {
      // Backspace over dot in "12.|345" -> browser sends "12345"
      const backspaced = parseLiveMoneyEdit('12345', '12.345', {
        decimalPlaces: 0,
        selectionStart: 2,
        lastKey: 'Backspace',
      });
      expect(backspaced.raw).toBe('1345');
      expect(backspaced.display).toBe('1.345');

      // Delete over dot in "12|.345" -> browser sends "12345"
      const deleted = parseLiveMoneyEdit('12345', '12.345', {
        decimalPlaces: 0,
        selectionStart: 2,
        lastKey: 'Delete',
      });
      expect(deleted.raw).toBe('1245');
      expect(deleted.display).toBe('1.245');
    });

    it('handles decimal live editing: dot-to-comma conversion, extra dot ignored, leading comma, negative', () => {
      const dotConverted = parseLiveMoneyEdit('1.500.', '1.500', {
        decimalPlaces: 2,
        selectionStart: 6,
      });
      expect(dotConverted.raw).toBe('1500.');
      expect(dotConverted.display).toBe('1.500,');
      expect(dotConverted.numeric).toBe(1500);
      expect(dotConverted.cursor).toBe(6);

      const leadingComma = parseLiveMoneyEdit(',', '', {
        decimalPlaces: 2,
        selectionStart: 1,
      });
      expect(leadingComma.raw).toBe('0.');
      expect(leadingComma.display).toBe('0,');
      expect(leadingComma.cursor).toBe(2);

      const extraDot = parseLiveMoneyEdit('1.500,2.', '1.500,2', {
        decimalPlaces: 2,
        selectionStart: 8,
      });
      expect(extraDot.raw).toBe('1500.2');
      expect(extraDot.display).toBe('1.500,2');

      const negativeOnly = parseLiveMoneyEdit('-', '', {
        decimalPlaces: 2,
        allowNegative: true,
        selectionStart: 1,
      });
      expect(negativeOnly).toEqual({
        raw: '-',
        display: '-',
        numeric: null,
        cursor: 1,
      });

      const negativeLeadingZeros = parseLiveMoneyEdit('-0050,5', '-0050,', {
        decimalPlaces: 2,
        allowNegative: true,
        selectionStart: 7,
      });
      expect(negativeLeadingZeros.raw).toBe('-50.5');
      expect(negativeLeadingZeros.display).toBe('-50,5');
      expect(negativeLeadingZeros.numeric).toBe(-50.5);
    });
  });
});
