import { formatCurrency } from '../lib/utils';

describe('formatCurrency', () => {
  test('formats all 6 supported currencies when passed as string codes', () => {
    expect(formatCurrency(150000, 'PYG')).toBe('₲ 150.000');
    expect(formatCurrency(1234.5, 'USD')).toBe('u$s 1.234,50');
    expect(formatCurrency(1234.5, 'ARS')).toBe('$ 1.234,50');
    expect(formatCurrency(1234.5, 'BRL')).toBe('R$ 1.234,50');
    expect(formatCurrency(1234.5, 'EUR')).toBe('€ 1.234,50');
    expect(formatCurrency(1234.5, 'MXN')).toBe('MX$ 1.234,50');
  });

  test('formats all 6 supported currencies when passed as CurrencyInfo objects', () => {
    expect(formatCurrency(150000, { code: 'PYG' })).toBe('₲ 150.000');
    expect(formatCurrency(1234.5, { code: 'USD' })).toBe('u$s 1.234,50');
    expect(formatCurrency(1234.5, { code: 'ARS' })).toBe('$ 1.234,50');
    expect(formatCurrency(1234.5, { code: 'BRL' })).toBe('R$ 1.234,50');
    expect(formatCurrency(1234.5, { code: 'EUR' })).toBe('€ 1.234,50');
    expect(formatCurrency(1234.5, { code: 'MXN' })).toBe('MX$ 1.234,50');
  });

  test('respects decimalPlaces overrides and custom currency symbols', () => {
    expect(formatCurrency(2500, { code: 'ARS', symbol: '$', decimalPlaces: 0 })).toBe('$ 2.500');
    expect(formatCurrency(99.9, { code: 'GBP', symbol: '£', decimalPlaces: 2 })).toBe('£ 99,90');
  });

  test('defaults to PYG when currency is null or undefined', () => {
    expect(formatCurrency(50000)).toBe('₲ 50.000');
    expect(formatCurrency(50000, null)).toBe('₲ 50.000');
    expect(formatCurrency(null, 'EUR')).toBe('€ 0,00');
  });
});
