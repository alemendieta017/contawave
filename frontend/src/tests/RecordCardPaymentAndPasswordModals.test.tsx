import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { AccountType, CreditCardListItemDto } from '@sistema-contable/shared';
import { RecordCardPaymentModal } from '../components/credit-cards/RecordCardPaymentModal';
import ChangePasswordModal from '../components/profile/ChangePasswordModal';
import { api } from '../services/api';
import { authService } from '../services/auth.service';
import { useAuth } from '../context/AuthContext';
import type { AccountOption } from '../types/account';

jest.mock('../services/api', () => ({
  api: {
    creditCards: {
      recordPayment: jest.fn(),
    },
  },
}));

jest.mock('../services/auth.service', () => ({
  authService: {
    changePassword: jest.fn(),
  },
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../components/transactions/AccountPickerSheet', () => ({
  __esModule: true,
  default: (props: {
    accounts: AccountOption[];
    selectedAccountId: string;
    onSelect: (acc: AccountOption) => void;
    label?: string;
  }) => (
    <div data-testid="mock-account-picker">
      <span>{props.label}</span>
      {props.accounts.map((acc) => (
        <button key={acc.id} type="button" onClick={() => props.onSelect(acc)}>
          select-{acc.id}
        </button>
      ))}
    </div>
  ),
}));

const accounts: AccountOption[] = [
  {
    id: 'acc-pyg',
    name: 'Banco Itaú PYG',
    type: AccountType.ASSET,
    isCashOrBank: true,
    isControlAccount: false,
    status: 'ACTIVE',
    balance: 5000000,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    rateToBase: 1,
  },
  {
    id: 'acc-usd',
    name: 'Banco USD',
    type: AccountType.ASSET,
    isCashOrBank: true,
    isControlAccount: false,
    status: 'ACTIVE',
    balance: 1000,
    currencyCode: 'USD',
    currencySymbol: '$',
    decimalPlaces: 2,
    rateToBase: 7500,
  },
];

function makeCard(overrides?: Partial<CreditCardListItemDto>): CreditCardListItemDto {
  return {
    id: 'card-1',
    name: 'Visa Oro',
    lastFour: '1234',
    accountId: 'acc-card',
    currencyId: 'cur-pyg',
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    rateToBase: 1,
    creditLimit: 10000000,
    availableCredit: 8500000,
    totalDebt: 1500000,
    totalDebtBase: 1500000,
    closingDay: 20,
    dueDay: 5,
    status: 'ACTIVE',
    nextPaymentDue: {
      period: '2026-10',
      label: 'Nov 2026',
      closingDate: '2026-10-20',
      dueDate: '2026-11-05',
      amount: 1000000,
      amountBase: 1000000,
      statementTotal: 1000000,
      paidAmount: 200000,
      minimumPayment: 150000,
      derivedStatus: 'CLOSED',
      isOverdue: false,
    },
    activeStatement: {
      id: 'cyc-2',
      period: '2026-12',
      label: 'Dic 2026',
      closingDate: '2026-12-20',
      dueDate: '2027-01-05',
      nextClosingDate: '2027-01-20',
      nextDueDate: '2027-02-05',
      minimumPayment: 100000,
      closedAt: null,
      closedByCatchup: false,
      needsReview: false,
      lastClosedTotal: null,
      derivedStatus: 'OPEN',
      previousClosingBalance: 0,
      paymentsRealized: 0,
      financedBalance: 0,
      purchasesAndInstallmentsGross: 500000,
      refundsAndCredits: 0,
      netPurchasesAndInstallments: 500000,
      financialCharges: 0,
      balanceAdjustment: 0,
      totalStatement: 500000,
      futureInstallments: 0,
      totalDebt: 500000,
      forecastPayable: 500000,
      unpostedInstallmentInterest: 0,
      deferredMovedOutAmount: 0,
      closingCharges: [],
      closingChargesTransactionId: null,
      balanceAdjustmentTransactionId: null,
      balanceAdjustmentMeta: null,
      movementsCount: 0,
    },
    ...overrides,
  } as CreditCardListItemDto;
}

describe('RecordCardPaymentModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('returns null when closed', () => {
    const { container } = render(
      <RecordCardPaymentModal
        isOpen={false}
        onClose={jest.fn()}
        card={makeCard()}
        accounts={accounts}
        onSuccess={jest.fn()}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  test('handles preset chips, cross-currency conversion hint, validation, submit success, and error', async () => {
    const onClose = jest.fn();
    const onSuccess = jest.fn();
    (api.creditCards.recordPayment as jest.Mock).mockResolvedValue({
      card: makeCard(),
      cycles: [],
    });

    render(
      <RecordCardPaymentModal
        isOpen={true}
        onClose={onClose}
        card={makeCard()}
        accounts={accounts}
        onSuccess={onSuccess}
      />,
    );

    expect(screen.getByText(/Restante Nov 2026/i)).toBeInTheDocument();

    // Switch to USD account to show cross-currency debit preview
    fireEvent.click(screen.getByRole('button', { name: 'select-acc-usd' }));
    expect(screen.getByText(/Se debitará/i)).toBeInTheDocument();

    // Click Mínimo and Deuda total chips
    fireEvent.click(screen.getByRole('button', { name: /Mínimo/i }));
    fireEvent.click(screen.getByRole('button', { name: /Deuda total/i }));
    fireEvent.click(screen.getByRole('button', { name: /Restante Nov 2026/i }));

    // Trigger amount <= 0 validation error
    const amountInput = screen.getByLabelText(/Monto en PYG/i) as HTMLInputElement;
    fireEvent.change(amountInput, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Registrar pago/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('El monto del pago debe ser mayor a 0.');

    // Enter valid amount, edit date and clear description -> undefined
    fireEvent.change(amountInput, { target: { value: '1000000' } });
    fireEvent.change(screen.getByLabelText(/Fecha de pago/i), { target: { value: '2026-11-01' } });
    fireEvent.change(screen.getByLabelText(/Concepto/i), { target: { value: '   ' } });

    // Submit error first
    (api.creditCards.recordPayment as jest.Mock).mockRejectedValueOnce(new Error('Error pago'));
    fireEvent.click(screen.getByRole('button', { name: /Registrar pago/i }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Error pago');
    });

    // Submit success
    fireEvent.click(screen.getByRole('button', { name: /Registrar pago/i }));
    await waitFor(() => {
      expect(api.creditCards.recordPayment).toHaveBeenCalledWith('card-1', {
        cashAccountId: 'acc-usd',
        amount: 1000000,
        paidAt: '2026-11-01',
        description: undefined,
      });
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalled();
    });
  });

  test('covers missing nextPaymentDue, zero debt default, missing cash account error, and overlay close', () => {
    const onClose = jest.fn();
    const base = makeCard();
    render(
      <RecordCardPaymentModal
        isOpen={true}
        onClose={onClose}
        card={makeCard({
          nextPaymentDue: undefined,
          totalDebt: 0,
          activeStatement: {
            ...base.activeStatement!,
            forecastPayable: 0,
            minimumPayment: null,
          },
        })}
        accounts={[]}
        onSuccess={jest.fn()}
      />,
    );

    fireEvent.submit(screen.getByRole('button', { name: /Registrar pago/i }).closest('form')!);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Selecciona una cuenta bancaria o efectivo.',
    );

    // Overlay backdrop click closes modal
    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalled();

    // Close button X also closes
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('covers fallback to totalDebt and Extracto label when paidAmount is 0', () => {
    const base = makeCard();
    const { rerender } = render(
      <RecordCardPaymentModal
        isOpen={true}
        onClose={jest.fn()}
        card={makeCard({
          nextPaymentDue: {
            period: '2026-10',
            label: 'Nov 2026',
            closingDate: '2026-10-20',
            dueDate: '2026-11-05',
            amount: 500000,
            amountBase: 500000,
            statementTotal: 500000,
            paidAmount: 0,
            minimumPayment: 50000,
            derivedStatus: 'CLOSED',
            isOverdue: false,
          },
        })}
        accounts={accounts}
        onSuccess={jest.fn()}
      />,
    );
    expect(screen.getByText(/Extracto Nov 2026/i)).toBeInTheDocument();

    rerender(
      <RecordCardPaymentModal
        isOpen={true}
        onClose={jest.fn()}
        card={makeCard({
          nextPaymentDue: undefined,
          totalDebt: 750000,
          activeStatement: {
            ...base.activeStatement!,
            forecastPayable: 300000,
            minimumPayment: 0,
          },
        })}
        accounts={accounts}
        onSuccess={jest.fn()}
      />,
    );
    expect(screen.getByText(/Total extracto/i)).toBeInTheDocument();
  });
});

describe('ChangePasswordModal', () => {
  const mockSetPassword = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'u1', hasPassword: true },
      setPassword: mockSetPassword,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('validates rules, mismatch, changePassword success with delayed close, and error state', async () => {
    const onClose = jest.fn();
    render(<ChangePasswordModal onClose={onClose} />);

    expect(screen.getByRole('heading', { name: 'Change Password' })).toBeInTheDocument();

    const inputs = document.querySelectorAll('input[type="password"]');
    const currentInput = inputs[0];
    const newInput = inputs[1];
    const confirmInput = inputs[2];

    fireEvent.change(currentInput, { target: { value: 'OldPass123!' } });
    fireEvent.change(newInput, { target: { value: 'weak' } });
    fireEvent.change(confirmInput, { target: { value: 'different' } });
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect(screen.getByText('Requirements:')).toBeInTheDocument();

    fireEvent.change(newInput, { target: { value: 'NewPass456!' } });
    fireEvent.change(confirmInput, { target: { value: 'NewPass456!' } });

    // Error branch first
    (authService.changePassword as jest.Mock).mockRejectedValueOnce(new Error('Wrong current'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Update Password' }));
    });
    expect(screen.getByText('Wrong current')).toBeInTheDocument();

    // Success branch with fallback empty message
    (authService.changePassword as jest.Mock).mockResolvedValueOnce({});
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Update Password' }));
    });
    expect(screen.getByText('Password updated successfully!')).toBeInTheDocument();

    act(() => {
      jest.advanceTimersByTime(1600);
    });
    expect(onClose).toHaveBeenCalled();
  });

  test('supports passwordless Google users calling setPassword and cancel/close buttons', async () => {
    const onClose = jest.fn();
    (useAuth as jest.Mock).mockReturnValue({
      user: { id: 'u2', hasPassword: false },
      setPassword: mockSetPassword,
    });
    mockSetPassword.mockResolvedValueOnce(undefined);

    render(<ChangePasswordModal onClose={onClose} />);

    expect(screen.getByRole('heading', { name: 'Set Local Password' })).toBeInTheDocument();

    const inputs = document.querySelectorAll('input[type="password"]');
    expect(inputs).toHaveLength(2);

    fireEvent.change(inputs[0], { target: { value: 'StrongPass1!' } });
    fireEvent.change(inputs[1], { target: { value: 'StrongPass1!' } });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Set Local Password' }));
    });

    expect(mockSetPassword).toHaveBeenCalledWith('StrongPass1!');
    expect(screen.getByText('Local password set successfully!')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: '✕' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
