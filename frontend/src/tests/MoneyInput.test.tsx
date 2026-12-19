import React, { useState } from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { MoneyInput } from '../components/ui/MoneyInput';

function StringControlledHarness({
  initial = '',
  decimalPlaces = 0,
  allowNegative = false,
  currencySymbol,
}: {
  initial?: string;
  decimalPlaces?: number;
  allowNegative?: boolean;
  currencySymbol?: string;
}) {
  const [raw, setRaw] = useState(initial);
  const [lastNumeric, setLastNumeric] = useState<number | null>(null);
  const [decimals, setDecimals] = useState(decimalPlaces);

  return (
    <div>
      <MoneyInput
        aria-label="Monto"
        value={raw}
        decimalPlaces={decimals}
        allowNegative={allowNegative}
        currencySymbol={currencySymbol}
        onValueChange={(nextRaw, nextNum) => {
          setRaw(nextRaw);
          setLastNumeric(nextNum);
        }}
      />
      <span data-testid="raw-val">{raw}</span>
      <span data-testid="num-val">{lastNumeric === null ? 'null' : String(lastNumeric)}</span>
      <button type="button" onClick={() => setDecimals(0)}>
        Switch PYG
      </button>
      <button type="button" onClick={() => setDecimals(2)}>
        Switch USD
      </button>
    </div>
  );
}

function NumericControlledHarness({
  initial = '' as number | '',
  decimalPlaces = 2,
}: {
  initial?: number | '';
  decimalPlaces?: number;
}) {
  const [val, setVal] = useState<number | ''>(initial);

  return (
    <div>
      <MoneyInput
        aria-label="Importe"
        value={val}
        decimalPlaces={decimalPlaces}
        onValueChange={(raw, num) => setVal(raw === '' || num === null ? '' : num)}
      />
      <span data-testid="num-state">{val === '' ? 'empty' : String(val)}</span>
    </div>
  );
}

describe('MoneyInput Component', () => {
  test('formats millions of Guaraníes cleanly and never introduces commas on typing or backspace', () => {
    render(<StringControlledHarness decimalPlaces={0} currencySymbol="₲" />);
    const input = screen.getByLabelText('Monto') as HTMLInputElement;

    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByText('₲')).toBeInTheDocument();

    // Simulate typing 10.000.000 digit by digit
    const digits = ['1', '0', '0', '0', '0', '0', '0', '0'];
    const expected = ['1', '10', '100', '1.000', '10.000', '100.000', '1.000.000', '10.000.000'];

    digits.forEach((d, idx) => {
      fireEvent.change(input, { target: { value: input.value + d } });
      expect(input.value).toBe(expected[idx]);
      expect(input.value).not.toContain(',');
    });
    expect(screen.getByTestId('raw-val')).toHaveTextContent('10000000');

    // Simulate typing stray comma or dot in PYG -> ignored, no comma ever appears
    fireEvent.change(input, { target: { value: input.value + ',' } });
    expect(input.value).toBe('10.000.000');
    fireEvent.change(input, { target: { value: input.value + '.' } });
    expect(input.value).toBe('10.000.000');

    // Backspace from 1.000 -> 100 without creating "1,00"
    fireEvent.change(input, { target: { value: '1000' } });
    expect(input.value).toBe('1.000');
    fireEvent.keyDown(input, { key: 'Backspace' });
    fireEvent.change(input, { target: { value: '1.00' } });
    expect(input.value).toBe('100');
    expect(screen.getByTestId('raw-val')).toHaveTextContent('100');
  });

  test('supports smooth decimal typing (comma and numpad dot) and backspace in USD', () => {
    render(<StringControlledHarness decimalPlaces={2} currencySymbol="u$s" />);
    const input = screen.getByLabelText('Monto') as HTMLInputElement;

    expect(input).toHaveAttribute('inputmode', 'decimal');

    // Type 1.000 then backspace -> "100" (NOT "1,00"!)
    fireEvent.change(input, { target: { value: '1000' } });
    expect(input.value).toBe('1.000');
    fireEvent.keyDown(input, { key: 'Backspace' });
    fireEvent.change(input, { target: { value: '1.00' } });
    expect(input.value).toBe('100');

    // Type numpad '.' on "100" -> "100," -> "100,0" -> "100,05"
    fireEvent.change(input, { target: { value: '100.' } });
    expect(input.value).toBe('100,');
    fireEvent.change(input, { target: { value: '100,0' } });
    expect(input.value).toBe('100,0');
    fireEvent.change(input, { target: { value: '100,05' } });
    expect(input.value).toBe('100,05');
    expect(screen.getByTestId('raw-val')).toHaveTextContent('100.05');
    expect(screen.getByTestId('num-val')).toHaveTextContent('100.05');
  });

  test('preserves intermediate decimal state ("10,", "10,0") even when parent stores a number', () => {
    render(<NumericControlledHarness decimalPlaces={2} />);
    const input = screen.getByLabelText('Importe') as HTMLInputElement;

    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '10' } });
    expect(input.value).toBe('10');

    fireEvent.change(input, { target: { value: '10,' } });
    expect(input.value).toBe('10,');
    expect(screen.getByTestId('num-state')).toHaveTextContent('10');

    fireEvent.change(input, { target: { value: '10,0' } });
    expect(input.value).toBe('10,0');
    expect(screen.getByTestId('num-state')).toHaveTextContent('10');

    fireEvent.change(input, { target: { value: '10,05' } });
    expect(input.value).toBe('10,05');
    expect(screen.getByTestId('num-state')).toHaveTextContent('10.05');
  });

  test('cleans dangling trailing comma and lone minus on blur', () => {
    render(<StringControlledHarness decimalPlaces={2} allowNegative />);
    const input = screen.getByLabelText('Monto') as HTMLInputElement;

    fireEvent.change(input, { target: { value: '25,' } });
    expect(input.value).toBe('25,');

    fireEvent.blur(input);
    expect(input.value).toBe('25');
    expect(screen.getByTestId('raw-val')).toHaveTextContent('25');

    fireEvent.change(input, { target: { value: '-' } });
    expect(input.value).toBe('-');

    fireEvent.blur(input);
    expect(input.value).toBe('');
    expect(screen.getByTestId('raw-val')).toHaveTextContent('');
  });

  test('handles pasted formatted values in both PYG and USD', () => {
    render(<StringControlledHarness decimalPlaces={2} />);
    const input = screen.getByLabelText('Monto') as HTMLInputElement;

    fireEvent.paste(input);
    fireEvent.change(input, { target: { value: '$1,234.56' } });
    expect(input.value).toBe('1.234,56');
    expect(screen.getByTestId('raw-val')).toHaveTextContent('1234.56');

    // Switch currency dynamically to PYG
    fireEvent.click(screen.getByRole('button', { name: 'Switch PYG' }));
    expect(input).toHaveAttribute('inputmode', 'numeric');
    expect(input.value).toBe('1.235');

    fireEvent.paste(input);
    fireEvent.change(input, { target: { value: '₲ 2.500.000,00' } });
    expect(input.value).toBe('2.500.000');
    expect(screen.getByTestId('raw-val')).toHaveTextContent('2500000');
  });
});
