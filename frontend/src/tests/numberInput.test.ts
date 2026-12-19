import { formatInputDisplay, parseInputRaw } from '../lib/utils';

describe('parseInputRaw & formatInputDisplay', () => {
  test('handles typing millions in Guaraníes (decimalPlaces = 0) without creating comma decimals', () => {
    let raw = '';
    const digits = ['1', '0', '0', '0', '0', '0', '0'];
    const expectedDisplays = ['1', '10', '100', '1.000', '10.000', '100.000', '1.000.000'];

    digits.forEach((digit, idx) => {
      const simulatedInput = formatInputDisplay(raw) + digit;
      raw = parseInputRaw(simulatedInput, 0);
      expect(formatInputDisplay(raw)).toBe(expectedDisplays[idx]);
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

  test('still supports comma decimals for decimal currencies', () => {
    expect(parseInputRaw('1.500,50', 2)).toBe('1500.50');
    expect(formatInputDisplay('1500.50')).toBe('1.500,50');
    expect(parseInputRaw('12,5')).toBe('12.5');
  });
});
