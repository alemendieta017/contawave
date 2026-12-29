import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, renderHook, act } from '@testing-library/react';
import type {
  CommitmentDto,
  CommitmentInstallmentDto,
  CreditCardMovementDto,
} from '@sistema-contable/shared';
import ForgiveInstallmentModal from '../components/commitments/ForgiveInstallmentModal';
import { StatementMovementsList } from '../components/credit-cards/StatementMovementsList';
import { formatGuarani, parseGuarani, useCurrencyInput } from '../hooks/useCurrencyInput';
import AdjustBalanceModal from '../components/AdjustBalanceModal';
import {
  addMonthsIso,
  calculateClientFrenchSchedule,
  computeColumnFillAmount,
  extractAccountsList,
  formatLoanBadgeDate,
  formatLoanShortDate,
  getLoanEditHref,
  getLoanInstallmentStatusMeta,
  getLoanStatusMeta,
  pickDefaultInterestExpenseAccount,
  pickSuggestedExpenseAccount,
  resolveLiabilityAccountPreview,
  roundToCurrencyDecimals,
} from '../components/loans/loan-ui';
import { api } from '../services/api';
import type { AccountOption } from '../types/account';

jest.mock('../services/api', () => ({
  api: {
    commitments: {
      forgiveInstallment: jest.fn(),
    },
    accounts: {
      adjustBalance: jest.fn(),
    },
    creditCards: {
      setTransactionCycleOverride: jest.fn(),
    },
    transactions: {
      delete: jest.fn(),
    },
  },
}));

jest.mock('next/link', () => {
  return function MockLink({
    href,
    children,
    onClick,
    className,
    title,
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: () => void;
    className?: string;
    title?: string;
  }) {
    return (
      <a href={href} onClick={onClick} className={className} title={title}>
        {children}
      </a>
    );
  };
});

const baseCurrency = { code: 'PYG', symbol: '₲', decimalPlaces: 0 };

const makeCommitment = (overrides: Partial<CommitmentDto> = {}): CommitmentDto =>
  ({
    id: 'com-1',
    direction: 'INFLOW',
    ...overrides,
  }) as CommitmentDto;

const makeInstallment = (
  overrides: Partial<CommitmentInstallmentDto> = {},
): CommitmentInstallmentDto =>
  ({
    id: 'inst-1',
    installmentNumber: 2,
    pendingAmount: 500000,
    ...overrides,
  }) as CommitmentInstallmentDto;

const makeAccount = (overrides: Partial<AccountOption> = {}): AccountOption => ({
  id: 'acc-1',
  name: 'Cuenta Genérica',
  type: 'EXPENSE',
  status: 'ACTIVE',
  balance: 0,
  ...overrides,
});

const makeMovement = (overrides: Partial<CreditCardMovementDto> = {}): CreditCardMovementDto =>
  ({
    id: 'mv-1',
    date: '2026-05-10',
    description: 'Supermercado',
    kind: 'PURCHASE',
    amount: 150000,
    counterpartAccountName: 'Alimentación',
    originModule: 'MANUAL',
    transactionId: 'tx-1',
    isOverridden: false,
    effectivePeriod: '2026-05',
    interestPosted: true,
    ...overrides,
  }) as CreditCardMovementDto;

describe('ForgiveInstallmentModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns null when closed', () => {
    const { container } = render(
      <ForgiveInstallmentModal
        isOpen={false}
        onClose={jest.fn()}
        commitment={makeCommitment()}
        installment={makeInstallment()}
        accounts={[makeAccount()]}
        baseCurrency={baseCurrency}
        onSuccess={jest.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('filters INFLOW accounts to active EXPENSE and picks intereses default', async () => {
    const updated = makeCommitment({ id: 'com-updated' });
    (api.commitments.forgiveInstallment as jest.Mock).mockResolvedValue(updated);
    const onSuccess = jest.fn().mockResolvedValue(undefined);
    const onClose = jest.fn();

    const accounts: AccountOption[] = [
      makeAccount({ id: 'exp-inactive', name: 'Intereses viejos', status: 'INACTIVE' }),
      makeAccount({ id: 'inc-1', name: 'Ventas', type: 'INCOME' }),
      makeAccount({ id: 'exp-other', name: 'Gastos varios', type: 'EXPENSE' }),
      makeAccount({ id: 'exp-int', name: 'Intereses moratorios', type: 'EXPENSE' }),
    ];

    render(
      <ForgiveInstallmentModal
        isOpen={true}
        onClose={onClose}
        commitment={makeCommitment({ direction: 'INFLOW' })}
        installment={makeInstallment({ pendingAmount: 250000 })}
        accounts={accounts}
        baseCurrency={baseCurrency}
        onSuccess={onSuccess}
      />,
    );

    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('exp-int');
    expect(select.options).toHaveLength(2);

    fireEvent.change(select, { target: { value: 'exp-other' } });
    fireEvent.change(screen.getByDisplayValue(/\d{4}-\d{2}-\d{2}/), {
      target: { value: '2026-06-15' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Acuerdo de quita/i), {
      target: { value: '  Quita acordada  ' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Condonar saldo' }));

    await waitFor(() => {
      expect(api.commitments.forgiveInstallment).toHaveBeenCalledWith('inst-1', {
        settledAt: '2026-06-15',
        expenseAccountId: 'exp-other',
        reason: 'Quita acordada',
      });
      expect(onSuccess).toHaveBeenCalledWith(updated);
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('filters OUTFLOW accounts to active INCOME/EQUITY and prefers CAPITAL role', () => {
    const accounts: AccountOption[] = [
      makeAccount({ id: 'exp-1', name: 'Gasto', type: 'EXPENSE' }),
      makeAccount({ id: 'inc-1', name: 'Descuentos obtenidos', type: 'INCOME' }),
      makeAccount({
        id: 'eq-cap',
        name: 'Patrimonio Neto',
        type: 'EQUITY',
        systemRole: 'CAPITAL',
      }),
    ];

    render(
      <ForgiveInstallmentModal
        isOpen={true}
        onClose={jest.fn()}
        commitment={makeCommitment({ direction: 'OUTFLOW' })}
        installment={makeInstallment()}
        accounts={accounts}
        baseCurrency={baseCurrency}
        onSuccess={jest.fn()}
      />,
    );

    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.value).toBe('eq-cap');
    expect(select.options).toHaveLength(2);
  });

  it('falls back to first option when no intereses/CAPITAL account and handles empty options', async () => {
    (api.commitments.forgiveInstallment as jest.Mock).mockResolvedValue(makeCommitment());

    const { rerender } = render(
      <ForgiveInstallmentModal
        isOpen={true}
        onClose={jest.fn()}
        commitment={makeCommitment({ direction: 'INFLOW' })}
        installment={makeInstallment()}
        accounts={[makeAccount({ id: 'exp-first', name: 'Incobrables', type: 'EXPENSE' })]}
        onSuccess={jest.fn()}
      />,
    );
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('exp-first');

    rerender(
      <ForgiveInstallmentModal
        isOpen={true}
        onClose={jest.fn()}
        commitment={makeCommitment({ direction: 'INFLOW' })}
        installment={makeInstallment()}
        accounts={[]}
        onSuccess={jest.fn()}
      />,
    );

    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Condonar saldo' }));

    await waitFor(() => {
      expect(api.commitments.forgiveInstallment).toHaveBeenCalledWith(
        'inst-1',
        expect.objectContaining({
          expenseAccountId: null,
          reason: undefined,
        }),
      );
    });
  });

  it('validates pendingAmount <= 0 and displays API errors', async () => {
    const onClose = jest.fn();
    const { rerender } = render(
      <ForgiveInstallmentModal
        isOpen={true}
        onClose={onClose}
        commitment={makeCommitment()}
        installment={makeInstallment({ pendingAmount: 0 })}
        accounts={[]}
        baseCurrency={baseCurrency}
        onSuccess={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Condonar saldo' }));
    expect(
      await screen.findByText('Esta cuota no tiene saldo pendiente por condonar.'),
    ).toBeInTheDocument();
    expect(api.commitments.forgiveInstallment).not.toHaveBeenCalled();

    (api.commitments.forgiveInstallment as jest.Mock).mockRejectedValueOnce(
      new Error('Fallo de red'),
    );
    rerender(
      <ForgiveInstallmentModal
        isOpen={true}
        onClose={onClose}
        commitment={makeCommitment()}
        installment={makeInstallment({ id: 'inst-2', pendingAmount: 1000 })}
        accounts={[]}
        baseCurrency={baseCurrency}
        onSuccess={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Condonar saldo' }));
    expect(await screen.findByText('Fallo de red')).toBeInTheDocument();
  });

  it('handles Escape key and ignores it while submitting', async () => {
    let resolveSubmit!: (val: CommitmentDto) => void;
    (api.commitments.forgiveInstallment as jest.Mock).mockReturnValue(
      new Promise<CommitmentDto>((resolve) => {
        resolveSubmit = resolve;
      }),
    );

    const onClose = jest.fn();
    render(
      <ForgiveInstallmentModal
        isOpen={true}
        onClose={onClose}
        commitment={makeCommitment()}
        installment={makeInstallment()}
        accounts={[]}
        baseCurrency={baseCurrency}
        onSuccess={jest.fn()}
      />,
    );

    fireEvent.keyDown(document, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Condonar saldo' }));
    expect(screen.getByRole('button', { name: 'Procesando...' })).toBeDisabled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSubmit(makeCommitment());
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});

describe('StatementMovementsList', () => {
  it('renders empty state when there are no movements', () => {
    const onOpenRefund = jest.fn();
    render(
      <StatementMovementsList
        movements={[]}
        currency={baseCurrency}
        liabilityAccountId="acc-cc"
        cardId="card-1"
        onOpenRefundModal={onOpenRefund}
      />,
    );

    expect(
      screen.getByText(
        'No hay movimientos registrados para este filtro en el extracto seleccionado.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Registrar reintegro/i }));
    expect(onOpenRefund).toHaveBeenCalledTimes(1);

    const newPurchaseLink = screen.getByRole('link', { name: /Nueva compra/i });
    expect(newPurchaseLink).toHaveAttribute(
      'href',
      '/transactions/new?mode=quick&type=EXPENSE&accountId=acc-cc&returnTo=/credit-cards/card-1',
    );
  });

  it('renders movement variants (overridden, pending interest, negative, missing counterpart, edit links)', () => {
    const movements: CreditCardMovementDto[] = [
      makeMovement({
        id: 'm1',
        description: 'Compra Farmacia',
        kind: 'PURCHASE',
        amount: 80000,
        isOverridden: true,
        effectivePeriod: '2026-06',
        originModule: 'MANUAL',
        transactionId: 'tx-farm',
      }),
      makeMovement({
        id: 'm2',
        description: 'Interés Cuota 2',
        kind: 'INSTALLMENT_INTEREST',
        amount: 12000,
        counterpartAccountName: null,
        originModule: 'CREDIT_CARD',
        transactionId: null,
        interestPosted: false,
      }),
      makeMovement({
        id: 'm3',
        description: 'Pago Resumen',
        kind: 'PAYMENT',
        amount: -200000,
        counterpartAccountName: 'Banco Itaú',
        originModule: 'CREDIT_CARD',
        transactionId: 'tx-pay',
      }),
      makeMovement({
        id: 'm4',
        description: 'Reintegro Promo',
        kind: 'REFUND',
        amount: -50000,
        counterpartAccountName: null,
        originModule: 'MANUAL',
        transactionId: 'tx-ref',
      }),
      makeMovement({
        id: 'm5',
        description: 'Cargo Administrativo',
        kind: 'CLOSING_CHARGE',
        amount: 0,
        counterpartAccountName: 'Gastos bancarios',
        originModule: 'CREDIT_CARD',
        transactionId: null,
      }),
    ];

    render(
      <StatementMovementsList
        movements={movements}
        currency={baseCurrency}
        liabilityAccountId="acc-cc"
        cardId="card-1"
        onOpenRefundModal={jest.fn()}
      />,
    );

    expect(screen.getAllByText('Pasado al resumen 2026-06').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Estimado').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Compra Farmacia').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Editar →')).toHaveLength(2);

    // Filter tabs
    fireEvent.click(screen.getByRole('button', { name: 'Compras' }));
    expect(screen.getAllByText('Compra Farmacia').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Pago Resumen')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cuotas' }));
    expect(screen.getAllByText('Interés Cuota 2').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'Pagos' }));
    expect(screen.getAllByText('Pago Resumen').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'Reintegros' }));
    expect(screen.getAllByText('Reintegro Promo').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cargos' }));
    expect(screen.getAllByText('Cargo Administrativo').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));

    // Search by description and counterpart
    const searchInput = screen.getByPlaceholderText('Buscar movimiento...');
    fireEvent.change(searchInput, { target: { value: 'itaú' } });
    expect(screen.getAllByText('Pago Resumen').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Compra Farmacia')).not.toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: 'inexistente' } });
    expect(
      screen.getByText(
        'No hay movimientos registrados para este filtro en el extracto seleccionado.',
      ),
    ).toBeInTheDocument();
  });

  it('handles inline cycle override, delete confirmation, and action errors for MANUAL movements', async () => {
    const onUpdated = jest.fn();
    const onReload = jest.fn().mockResolvedValue(undefined);
    (api.creditCards.setTransactionCycleOverride as jest.Mock).mockResolvedValue({
      card: { id: 'card-1' },
    });
    (api.transactions.delete as jest.Mock).mockResolvedValue(undefined);

    const movements: CreditCardMovementDto[] = [
      makeMovement({
        id: 'mv-defer',
        transactionId: 'tx-defer',
        description: 'Compra Borde',
        originModule: 'MANUAL',
        naturalPeriod: '2026-05',
        effectivePeriod: '2026-05',
        canDeferToNext: true,
        canRevertDefer: false,
      }),
      makeMovement({
        id: 'mv-revert',
        transactionId: 'tx-revert',
        description: 'Interés Cuota Confirmado',
        kind: 'INSTALLMENT_INTEREST',
        originModule: 'MANUAL',
        interestPosted: true,
        naturalPeriod: '2026-05',
        effectivePeriod: '2026-06',
        canDeferToNext: false,
        canRevertDefer: true,
      }),
    ];

    render(
      <StatementMovementsList
        movements={movements}
        currency={baseCurrency}
        liabilityAccountId="acc-cc"
        cardId="card-1"
        selectedPeriod="2026-05"
        onUpdated={onUpdated}
        onReload={onReload}
        onOpenRefundModal={jest.fn()}
      />,
    );

    // Defer to next summary
    fireEvent.click(screen.getAllByRole('button', { name: 'Pasar al próximo' })[0]);
    await waitFor(() => {
      expect(api.creditCards.setTransactionCycleOverride).toHaveBeenCalledWith(
        'card-1',
        'tx-defer',
        { targetStatementPeriod: '2026-06' },
        '2026-05',
      );
      expect(onUpdated).toHaveBeenCalledTimes(1);
    });

    // Revert override error path
    (api.creditCards.setTransactionCycleOverride as jest.Mock).mockRejectedValueOnce(
      new Error('Error al mover'),
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Volver a este resumen' })[0]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Error al mover');

    // Delete cancel and confirm
    fireEvent.click(
      screen.getAllByRole('button', { name: 'Eliminar Interés Cuota Confirmado' })[0],
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancelar' })[0]);
    expect(api.transactions.delete).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getAllByRole('button', { name: 'Eliminar Interés Cuota Confirmado' })[0],
    );
    fireEvent.click(screen.getAllByRole('button', { name: 'Confirmar' })[0]);
    await waitFor(() => {
      expect(api.transactions.delete).toHaveBeenCalledWith('tx-revert');
      expect(onReload).toHaveBeenCalledTimes(1);
    });

    // Delete error path
    (api.transactions.delete as jest.Mock).mockRejectedValueOnce(new Error('Error al eliminar'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar Compra Borde' })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Confirmar' })[0]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Error al eliminar');
  });

  it('calls onReload after cycle override when onUpdated is omitted', async () => {
    const onReload = jest.fn().mockResolvedValue(undefined);
    (api.creditCards.setTransactionCycleOverride as jest.Mock).mockResolvedValue({});

    render(
      <StatementMovementsList
        movements={[
          makeMovement({
            id: 'mv-only-reload',
            transactionId: 'tx-only-reload',
            description: 'Compra Reload',
            originModule: 'MANUAL',
            naturalPeriod: '2026-05',
            canDeferToNext: true,
          }),
        ]}
        currency={baseCurrency}
        liabilityAccountId="acc-cc"
        cardId="card-1"
        onReload={onReload}
        onOpenRefundModal={jest.fn()}
      />,
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Pasar al próximo' })[0]);
    await waitFor(() => {
      expect(api.creditCards.setTransactionCycleOverride).toHaveBeenCalled();
      expect(onReload).toHaveBeenCalledTimes(1);
    });
  });
});

describe('useCurrencyInput and helpers', () => {
  it('formats and parses Guaraníes values', () => {
    expect(formatGuarani(null)).toBe('');
    expect(formatGuarani(undefined)).toBe('');
    expect(formatGuarani('')).toBe('');
    expect(formatGuarani('abc')).toBe('');
    expect(formatGuarani('1500000')).toBe('1.500.000');
    expect(formatGuarani(Number.NaN)).toBe('');
    expect(formatGuarani(1500.6)).toBe('1.501');

    expect(parseGuarani(null)).toBe(0);
    expect(parseGuarani(undefined)).toBe(0);
    expect(parseGuarani('')).toBe(0);
    expect(parseGuarani('1.500.000')).toBe(1500000);
    expect(parseGuarani('abc')).toBe(0);
  });

  it('works in uncontrolled mode with allowEmpty, min/max clamping, setValue and blur', () => {
    const onChange = jest.fn();
    const { result } = renderHook(() =>
      useCurrencyInput({
        defaultValue: 0,
        allowEmpty: true,
        min: 100,
        max: 5000,
        onChange,
      }),
    );

    expect(result.current.displayValue).toBe('');
    expect(result.current.inputProps.inputMode).toBe('numeric');

    act(() => {
      result.current.handleChange({
        currentTarget: { value: '2500', selectionStart: 4 },
      } as React.ChangeEvent<HTMLInputElement>);
    });
    expect(result.current.numericValue).toBe(2500);
    expect(onChange).toHaveBeenLastCalledWith(2500);

    // Clamp above max
    act(() => {
      result.current.handleChange({
        currentTarget: { value: '9999', selectionStart: 4 },
      } as React.ChangeEvent<HTMLInputElement>);
    });
    expect(result.current.numericValue).toBe(5000);

    // Clear input -> empty clamped to min
    act(() => {
      result.current.handleChange({
        currentTarget: { value: '', selectionStart: 0 },
      } as React.ChangeEvent<HTMLInputElement>);
    });
    expect(result.current.numericValue).toBe(100);

    act(() => {
      result.current.setValue(3000);
    });
    expect(result.current.numericValue).toBe(3000);

    act(() => {
      result.current.handleBlur();
    });
    expect(result.current.displayValue).toBe('3.000');
  });

  it('works in controlled decimal mode and finalizes draft on blur', () => {
    const onChange = jest.fn();
    const { result } = renderHook(
      ({ value }) =>
        useCurrencyInput({
          value,
          allowEmpty: true,
          decimalPlaces: 2,
          onChange,
        }),
      { initialProps: { value: 0 } },
    );

    expect(result.current.displayValue).toBe('');
    expect(result.current.inputProps.inputMode).toBe('decimal');

    act(() => {
      result.current.handleChange({
        currentTarget: { value: '12,5', selectionStart: 4 },
      } as React.ChangeEvent<HTMLInputElement>);
    });
    expect(onChange).toHaveBeenCalled();

    act(() => {
      result.current.handleChange({
        currentTarget: { value: '12,', selectionStart: 3 },
      } as React.ChangeEvent<HTMLInputElement>);
    });

    act(() => {
      result.current.handleBlur();
    });
    expect(onChange).toHaveBeenCalled();
  });

  it('restores cursor position on attached input element', () => {
    function TestInput() {
      const { inputProps } = useCurrencyInput({ defaultValue: 1000 });
      return <input aria-label="monto" {...inputProps} />;
    }

    render(<TestInput />);
    const input = screen.getByLabelText('monto') as HTMLInputElement;
    const setSelectionRangeSpy = jest.spyOn(input, 'setSelectionRange');

    fireEvent.change(input, { target: { value: '15000', selectionStart: 3 } });
    expect(setSelectionRangeSpy).toHaveBeenCalled();
  });
});

describe('AdjustBalanceModal branch coverage', () => {
  const allAccounts: AccountOption[] = [
    makeAccount({ id: 'acc-inc', name: 'Otros Ingresos', type: 'INCOME' }),
    makeAccount({ id: 'acc-exp', name: 'Otros Gastos', type: 'EXPENSE' }),
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns null when closed', () => {
    const { container } = render(
      <AdjustBalanceModal
        isOpen={false}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        account={{ id: 'a1', name: 'Caja', type: 'ASSET', balance: 100 }}
        allAccounts={allAccounts}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it('shows blocked message for credit card accounts with link and fallback link', () => {
    const onClose = jest.fn();
    const { rerender } = render(
      <AdjustBalanceModal
        isOpen={true}
        onClose={onClose}
        onSuccess={jest.fn()}
        account={{
          id: 'cc-acc',
          name: 'Visa',
          type: 'LIABILITY',
          balance: 500000,
          controlType: 'CREDIT_CARD',
          linkedCreditCardId: 'card-42',
          capabilities: { allowManualBalanceAdjustment: false } as never,
        }}
        allAccounts={allAccounts}
      />,
    );

    const link = screen.getByRole('link', { name: /Editar tarjeta/i });
    expect(link).toHaveAttribute('href', '/credit-cards/card-42?edit=balance');
    fireEvent.click(link);
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <AdjustBalanceModal
        isOpen={true}
        onClose={onClose}
        onSuccess={jest.fn()}
        account={{
          id: 'cc-acc-2',
          name: 'Master',
          type: 'LIABILITY',
          balance: 0,
          controlType: 'CREDIT_CARD',
          linkedCreditCardId: null,
          capabilities: { allowManualBalanceAdjustment: false } as never,
        }}
        allAccounts={allAccounts}
      />,
    );
    expect(screen.getByRole('link', { name: /Editar tarjeta/i })).toHaveAttribute(
      'href',
      '/credit-cards',
    );
  });

  it('shows generic blocked message for non-credit-card control accounts', () => {
    render(
      <AdjustBalanceModal
        isOpen={true}
        onClose={jest.fn()}
        onSuccess={jest.fn()}
        account={{
          id: 'sys-1',
          name: 'Control',
          type: 'ASSET',
          balance: 0,
          isControlAccount: true,
          capabilities: { allowManualBalanceAdjustment: false } as never,
        }}
        allAccounts={allAccounts}
      />,
    );
    expect(
      screen.getByText('Esta cuenta es de control o sistema y no admite ajuste manual de saldo.'),
    ).toBeInTheDocument();
  });

  it('handles LIABILITY delta inversion, CATEGORY validation, reset on sign flip, API error, Escape and backdrop', async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();
    (api.accounts.adjustBalance as jest.Mock).mockRejectedValueOnce(new Error('No permitido'));

    const { container } = render(
      <AdjustBalanceModal
        isOpen={true}
        onClose={onClose}
        onSuccess={onSuccess}
        account={{
          id: 'liab-1',
          name: 'Deuda Proveedor',
          type: 'LIABILITY',
          balance: 1000,
        }}
        allAccounts={allAccounts}
      />,
    );

    expect(screen.getByText(/Deuda Proveedor • Pasivo/i)).toBeInTheDocument();

    const input = screen.getByLabelText(/Nuevo Saldo de la Cuenta/i);
    fireEvent.focus(input);

    // Increase liability -> requires EXPENSE
    fireEvent.change(input, { target: { value: '1500' } });
    expect(screen.getByText('Contabilizar como Egreso')).toBeInTheDocument();

    // Select CATEGORY mode and submit without category
    fireEvent.click(screen.getByText('Contabilizar como Egreso'));
    const form = container.querySelector('form')!;
    fireEvent.submit(form);
    expect(
      await screen.findByText(/Por favor selecciona una categoría de egreso/i),
    ).toBeInTheDocument();

    // Decrease liability -> requires INCOME
    fireEvent.change(input, { target: { value: '500' } });
    expect(screen.getByText('Contabilizar como Ingreso')).toBeInTheDocument();

    // Clear input and minus sign
    fireEvent.change(input, { target: { value: '-' } });
    fireEvent.change(input, { target: { value: '' } });

    // Submit with CAPITAL to trigger API error
    fireEvent.change(input, { target: { value: '2000' } });
    fireEvent.click(screen.getByText('Contabilizar contra capital'));
    fireEvent.click(screen.getByRole('button', { name: 'Modificar Saldo' }));
    expect(await screen.findByText('No permitido')).toBeInTheDocument();

    // Submit with no delta -> closes modal without calling API
    const callsBefore = (api.accounts.adjustBalance as jest.Mock).mock.calls.length;
    fireEvent.change(input, { target: { value: '1000' } });
    fireEvent.submit(form);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.accounts.adjustBalance).toHaveBeenCalledTimes(callsBefore);

    // Escape closes; non-Escape ignored
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);

    // Backdrop click closes; inner click does not
    const backdrop = container.firstChild as HTMLElement;
    fireEvent.click(form);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

describe('loan-ui helpers branch coverage', () => {
  it('builds edit hrefs and extracts account lists', () => {
    expect(getLoanEditHref('loan-1')).toBe('/loans/loan-1/edit');
    expect(getLoanEditHref('loan-1', 'prepay')).toBe('/loans/loan-1/edit?intent=prepay');

    const accs = [makeAccount({ id: 'a1' })];
    expect(extractAccountsList(accs)).toBe(accs);
    expect(extractAccountsList({ accounts: accs })).toEqual(accs);
    expect(extractAccountsList(null, accs)).toBe(accs);
    expect(extractAccountsList('invalid')).toEqual([]);
  });

  it('formats dates and adds months with month-end clamping', () => {
    expect(addMonthsIso('2025-01-31', 1)).toBe('2025-02-28');
    expect(addMonthsIso('invalid', 2)).toBe('invalid');

    expect(formatLoanShortDate(null)).toBe('—');
    expect(formatLoanShortDate('not-a-date')).toBe('not-a-date');
    expect(formatLoanShortDate('2026-03-09')).toBe('09/03/2026');

    expect(formatLoanBadgeDate(undefined)).toBe('—');
    expect(formatLoanBadgeDate('raw')).toBe('raw');
    expect(formatLoanBadgeDate('2026-03-09')).toBe('9 Mar');

    expect(roundToCurrencyDecimals(1.23456, 2)).toBeCloseTo(1.23, 4);
    expect(roundToCurrencyDecimals(1.23456, 10)).toBeCloseTo(1.2346, 5);
    expect(roundToCurrencyDecimals(0, -1)).toBe(0);
  });

  it('calculates French schedule for zero and positive rates', () => {
    const zeroRate = calculateClientFrenchSchedule({
      principal: 300000,
      annualRate: 0,
      count: 3,
      firstDueDate: '2026-01-15',
    });
    expect(zeroRate).toHaveLength(3);
    expect(zeroRate[0].interestAmount).toBe(0);
    expect(zeroRate.reduce((sum, r) => sum + r.principalAmount, 0)).toBe(300000);

    const posRate = calculateClientFrenchSchedule({
      principal: 1000,
      annualRate: 12,
      count: 2,
      firstDueDate: '2026-01-31',
      startInstallmentNumber: 5,
      decimalPlaces: 2,
    });
    expect(posRate[0].installmentNumber).toBe(5);
    expect(posRate[0].interestAmount).toBe(10);
    expect(posRate[1].dueDate).toBe('2026-02-28');
  });

  it('computes column fill amounts for all modes', () => {
    expect(computeColumnFillAmount('ZERO', 100, 'k', 1000, {}, 0)).toBe(0);
    expect(computeColumnFillAmount('FIXED', -5, 'k', 1000, {}, 0)).toBe(0);
    expect(computeColumnFillAmount('FIXED', 250.4, 'k', 1000, {}, 0)).toBe(250);
    expect(computeColumnFillAmount('PCT_CAPITAL', 2.5, 'k', 1000, {}, 2)).toBe(25);
    expect(computeColumnFillAmount('PCT_COL', 10, 'seg', 1000, { seg: 200 }, 2)).toBe(20);
    expect(computeColumnFillAmount('PCT_COL', 10, 'missing', 1000, {}, 2)).toBe(0);
    expect(computeColumnFillAmount('UNKNOWN' as never, 10, 'k', 1000, {}, 0)).toBe(0);
  });

  it('picks default and suggested expense accounts and resolves preview name collisions', () => {
    const accounts: AccountOption[] = [
      makeAccount({ id: 'inact', name: 'Intereses y cargos', status: 'INACTIVE' }),
      makeAccount({ id: 'cash', name: 'Caja Intereses', isCashOrBank: true }),
      makeAccount({ id: 'ctrl', name: 'Control', isControlAccount: true }),
      makeAccount({ id: 'gen', name: 'Gastos generales', type: 'EXPENSE' }),
      makeAccount({ id: 'seg', name: 'Seguro de vida', type: 'EXPENSE' }),
      makeAccount({ id: 'iva', name: 'IVA Crédito', type: 'EXPENSE' }),
      makeAccount({ id: 'adm', name: 'Gastos administrativos', type: 'EXPENSE' }),
      makeAccount({ id: 'int-acc', name: 'Intereses bancarios', type: 'EXPENSE' }),
    ];

    expect(pickDefaultInterestExpenseAccount(accounts)?.id).toBe('int-acc');
    expect(pickDefaultInterestExpenseAccount([])).toBeUndefined();
    expect(
      pickDefaultInterestExpenseAccount([makeAccount({ id: 'f1', name: 'Comisión banco' })])?.id,
    ).toBe('f1');
    expect(pickDefaultInterestExpenseAccount([makeAccount({ id: 'f2', name: 'Varios' })])?.id).toBe(
      'f2',
    );
    expect(
      pickDefaultInterestExpenseAccount([makeAccount({ id: 'f3', name: 'Interés local' })])?.id,
    ).toBe('f3');
    expect(
      pickDefaultInterestExpenseAccount([
        makeAccount({ id: 'f4', name: 'Intereses y cargos financieros' }),
      ])?.id,
    ).toBe('f4');

    expect(pickSuggestedExpenseAccount(accounts, 'Seguro desgravamen')?.id).toBe('seg');
    expect(pickSuggestedExpenseAccount(accounts, 'IVA 10%')?.id).toBe('iva');
    expect(pickSuggestedExpenseAccount(accounts, 'Comisión bancaria')?.id).toBe('adm');
    expect(pickSuggestedExpenseAccount(accounts, 'Otro concepto')?.id).toBe('int-acc');

    const existing = [
      makeAccount({ id: 'l1', name: 'Préstamo Banco' }),
      makeAccount({ id: 'l2', name: 'Préstamo Banco (2)' }),
    ];
    expect(resolveLiabilityAccountPreview('', existing)).toEqual({
      previewName: 'Nuevo Préstamo',
      hasCollision: false,
    });
    expect(resolveLiabilityAccountPreview('Préstamo Banco', existing)).toEqual({
      previewName: 'Préstamo Banco (3)',
      hasCollision: true,
    });
    expect(resolveLiabilityAccountPreview('Préstamo Banco', [existing[0]], 'l1')).toEqual({
      previewName: 'Préstamo Banco',
      hasCollision: false,
    });
  });

  it('returns installment and loan status metadata', () => {
    expect(getLoanInstallmentStatusMeta('PAID', false).label).toBe('Pagada');
    expect(getLoanInstallmentStatusMeta('PARTIAL', true).label).toBe('Parcial · Vencida');
    expect(getLoanInstallmentStatusMeta('PARTIAL', false).label).toBe('Parcial');
    expect(getLoanInstallmentStatusMeta('OVERDUE', true).label).toBe('Vencida');
    expect(getLoanInstallmentStatusMeta('PENDING', true).label).toBe('Vencida');
    expect(getLoanInstallmentStatusMeta('PENDING', false).label).toBe('Pendiente');

    expect(getLoanStatusMeta('SETTLED').label).toBe('Saldado');
    expect(getLoanStatusMeta('ACTIVE').label).toBe('Activo');
  });
});
