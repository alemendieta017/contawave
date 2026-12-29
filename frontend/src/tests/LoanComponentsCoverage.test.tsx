import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AccountType, LoanDto } from '@sistema-contable/shared';
import LoanColumnDrawer, { DraftLoanColumn } from '../components/loans/LoanColumnDrawer';
import PayLoanInstallmentModal from '../components/loans/PayLoanInstallmentModal';
import LoanPlanForm, { CurrencyItem } from '../components/loans/LoanPlanForm';
import { api } from '../services/api';
import type { AccountOption } from '../types/account';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('next/link', () => ({
  __esModule: true,
  default: ({
    href,
    children,
    onClick,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    onClick?: () => void;
    className?: string;
  }) => (
    <a href={href} onClick={onClick} className={className}>
      {children}
    </a>
  ),
}));

jest.mock('../services/api', () => ({
  api: {
    loans: {
      create: jest.fn(),
      updatePlan: jest.fn(),
      payInstallment: jest.fn(),
    },
    accounts: {
      summary: jest.fn(),
    },
  },
}));

jest.mock('../components/AccountModal', () => ({
  __esModule: true,
  default: ({
    onClose,
    onSuccess,
    initialName,
  }: {
    onClose: () => void;
    onSuccess: (created?: { id: string }) => Promise<void> | void;
    initialName?: string;
  }) => (
    <div data-testid="mock-account-modal">
      <span>New:{initialName}</span>
      <button type="button" onClick={() => void onSuccess({ id: 'acc-new-1' })}>
        ConfirmQuickAcc
      </button>
      <button type="button" onClick={onClose}>
        CancelQuickAcc
      </button>
    </div>
  ),
}));

jest.mock('../components/transactions/AccountPickerSheet', () => ({
  __esModule: true,
  default: ({
    label,
    placeholder,
    selectedAccountId,
    onSelect,
    onQuickCreateAccount,
    accounts,
    renderTrigger,
  }: {
    label?: string;
    placeholder?: string;
    selectedAccountId: string;
    onSelect: (acc: AccountOption) => void;
    onQuickCreateAccount?: (name: string, type?: AccountType) => void;
    accounts: AccountOption[];
    renderTrigger?: (ctx: { open: () => void }) => React.ReactNode;
  }) => (
    <div>
      {renderTrigger ? renderTrigger({ open: jest.fn() }) : null}
      <select
        aria-label={label || placeholder || 'picker'}
        value={selectedAccountId}
        onChange={(e) => {
          const found = accounts.find((a) => a.id === e.target.value);
          if (found) onSelect(found);
        }}
      >
        <option value="">Ninguna</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
      {onQuickCreateAccount && (
        <button type="button" onClick={() => onQuickCreateAccount('Cuenta Rápida')}>
          QuickAcc:{label || 'picker'}
        </button>
      )}
    </div>
  ),
}));

const pygCurrency: CurrencyItem = {
  id: 'cur-pyg',
  code: 'PYG',
  name: 'Guaraní',
  symbol: '₲',
  decimalPlaces: 0,
  isBase: true,
};

const usdCurrency: CurrencyItem = {
  id: 'cur-usd',
  code: 'USD',
  name: 'Dólar',
  symbol: '$',
  decimalPlaces: 2,
  isBase: false,
};

const sampleAccounts: AccountOption[] = [
  {
    id: 'acc-bank',
    name: 'Banco Itaú',
    type: AccountType.ASSET,
    isCashOrBank: true,
    status: 'ACTIVE',
    balance: 20000000,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'acc-int',
    name: 'Intereses Financieros',
    type: AccountType.EXPENSE,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'acc-seg',
    name: 'Seguros',
    type: AccountType.EXPENSE,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'acc-inc',
    name: 'Descuentos Obtenidos',
    type: AccountType.INCOME,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
];

const draftCols: DraftLoanColumn[] = [
  {
    id: 'col-int',
    clientKey: 'col-int',
    name: 'Interés',
    expenseAccountId: 'acc-int',
    isActive: true,
    locked: true,
    hasAllocations: true,
    rule: 'CALC',
    ruleVal: 0,
    refColKey: '',
  },
  {
    id: 'col-seg',
    clientKey: 'col-seg',
    name: 'Seguro',
    expenseAccountId: 'acc-seg',
    isActive: true,
    locked: false,
    hasAllocations: false,
    rule: 'FIXED',
    ruleVal: 25000,
    refColKey: '',
  },
];

function makeEditLoan(): LoanDto {
  return {
    id: 'loan-1',
    name: 'Préstamo Auto',
    currencyId: 'cur-pyg',
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    rateToBase: 1,
    initialPrincipal: 1000000,
    annualRate: 12,
    openingDate: '2026-10-01',
    startInstallmentNumber: 1,
    totalInstallmentsCount: 3,
    liabilityAccountId: 'acc-loan-1',
    liabilityAccountName: 'Préstamo Auto',
    defaultPaymentAccountId: 'acc-bank',
    defaultPaymentAccountName: 'Banco Itaú',
    initialTransactionId: 'tx-init',
    initialTransaction: null,
    status: 'ACTIVE',
    paidPrincipal: 400000,
    pendingPrincipal: 600000,
    paidChargesTotal: 20000,
    totalPaid: 420000,
    progressPercent: 40,
    paidInstallmentsCount: 1,
    pendingInstallmentsCount: 2,
    nextDueDate: '2026-12-01',
    nextInstallmentNumber: 2,
    nextInstallmentPendingTotal: 230000,
    isNextOverdue: false,
    activeMovementsCount: 2,
    capitalAdjustmentsCount: 0,
    deleteActionPreview: 'BLOCKED',
    chargeColumns: [
      {
        id: 'col-int',
        name: 'Interés',
        expenseAccountId: 'acc-int',
        expenseAccountName: 'Intereses Financieros',
        isActive: true,
        sortOrder: 0,
        hasAllocations: true,
      },
      {
        id: 'col-seg',
        name: 'Seguro',
        expenseAccountId: 'acc-seg',
        expenseAccountName: 'Seguros',
        isActive: true,
        sortOrder: 1,
        hasAllocations: false,
      },
    ],
    installments: [
      {
        id: 'inst-1',
        loanId: 'loan-1',
        installmentNumber: 1,
        dueDate: '2026-11-01',
        principalAmount: 300000,
        charges: { 'col-int': 20000, 'col-seg': 0 },
        paidPrincipal: 300000,
        pendingPrincipal: 0,
        paidCharges: { 'col-int': 20000, 'col-seg': 0 },
        pendingCharges: { 'col-int': 0, 'col-seg': 0 },
        scheduledTotal: 320000,
        paidTotal: 320000,
        pendingTotal: 0,
        status: 'PAID',
        isOverdue: false,
        allocations: [
          {
            id: 'a-1',
            installmentId: 'inst-1',
            transactionId: 'tx-1',
            principalJournalEntryId: 'je-1',
            allocatedPrincipal: 300000,
            allocatedCharges: { 'col-int': 20000 },
            totalAmount: 320000,
            paidAt: '2026-11-01',
            paymentAccountId: 'acc-bank',
            paymentAccountName: 'Banco Itaú',
            createdAt: '2026-11-01T00:00:00Z',
          },
        ],
      },
      {
        id: 'inst-2',
        loanId: 'loan-1',
        installmentNumber: 2,
        dueDate: '2026-12-01',
        principalAmount: 300000,
        charges: { 'col-int': 25000, 'col-seg': 5000 },
        paidPrincipal: 100000,
        pendingPrincipal: 200000,
        paidCharges: { 'col-int': 0, 'col-seg': 0 },
        pendingCharges: { 'col-int': 25000, 'col-seg': 5000 },
        scheduledTotal: 330000,
        paidTotal: 100000,
        pendingTotal: 230000,
        status: 'PARTIAL',
        isOverdue: false,
        allocations: [
          {
            id: 'a-2',
            installmentId: 'inst-2',
            transactionId: 'tx-2',
            principalJournalEntryId: 'je-2',
            allocatedPrincipal: 100000,
            allocatedCharges: {},
            totalAmount: 100000,
            paidAt: '2026-11-15',
            paymentAccountId: 'acc-bank',
            paymentAccountName: 'Banco Itaú',
            createdAt: '2026-11-15T00:00:00Z',
          },
        ],
      },
      {
        id: 'inst-3',
        loanId: 'loan-1',
        installmentNumber: 3,
        dueDate: '2027-01-01',
        principalAmount: 400000,
        charges: { 'col-int': 15000, 'col-seg': 5000 },
        paidPrincipal: 0,
        pendingPrincipal: 400000,
        paidCharges: { 'col-int': 0, 'col-seg': 0 },
        pendingCharges: { 'col-int': 15000, 'col-seg': 5000 },
        scheduledTotal: 420000,
        paidTotal: 0,
        pendingTotal: 420000,
        status: 'PENDING',
        isOverdue: false,
        allocations: [],
      },
    ],
    createdAt: '2026-10-01T00:00:00Z',
  };
}

describe('LoanColumnDrawer Coverage', () => {
  test('returns null when closed and supports all modes, presets, quick-create, and apply', () => {
    const onApply = jest.fn();
    const onClose = jest.fn();
    const onQuickCreate = jest.fn();

    const { rerender } = render(
      <LoanColumnDrawer
        isOpen={false}
        isEditMode={false}
        columns={draftCols}
        accounts={sampleAccounts}
        currency={pygCurrency}
        onClose={onClose}
        onApply={onApply}
        onQuickCreateExpense={onQuickCreate}
      />,
    );
    expect(screen.queryByText(/Agregar columna/i)).not.toBeInTheDocument();

    rerender(
      <LoanColumnDrawer
        isOpen={true}
        isEditMode={true}
        columns={draftCols}
        accounts={sampleAccounts}
        currency={pygCurrency}
        onClose={onClose}
        onApply={onApply}
        onQuickCreateExpense={onQuickCreate}
      />,
    );

    // Preset chips
    fireEvent.click(screen.getByRole('button', { name: /Seguro de vida/i }));
    expect(screen.getByLabelText('Cómo autorellenar')).toHaveValue('PCT_CAPITAL');

    fireEvent.click(screen.getByRole('button', { name: /IVA 10% s\/ interés/i }));
    expect(screen.getByLabelText('Columna base')).toHaveValue('col-int');

    fireEvent.click(screen.getByRole('button', { name: /IVA 10% s\/ Seguro/i }));
    expect(screen.getByLabelText('Columna base')).toHaveValue('col-seg');

    fireEvent.click(screen.getByRole('button', { name: /Gasto fijo mensual/i }));
    expect(screen.getByLabelText('Cómo autorellenar')).toHaveValue('FIXED');

    fireEvent.click(screen.getByRole('button', { name: /En blanco \(a mano\)/i }));
    expect(screen.getByText(/Se agregará en.*para editar a mano/i)).toBeInTheDocument();

    // Quick-create expense
    fireEvent.click(screen.getByRole('button', { name: /QuickAcc:Categoría de gasto/i }));
    expect(onQuickCreate).toHaveBeenCalled();

    // Apply with blank name -> falls back to 'Cargo Extra'
    fireEvent.change(screen.getByLabelText('Nombre de la columna'), { target: { value: '   ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar columna' }));
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Cargo Extra', mode: 'ZERO', value: 0 }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(onClose).toHaveBeenCalled();
  });
});

describe('PayLoanInstallmentModal Coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.loans.payInstallment as jest.Mock).mockResolvedValue(makeEditLoan());
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });
  });

  test('covers omitted charge menu, extra charges validation, restore, Escape, Ctrl+Enter, and errors', async () => {
    const loan = makeEditLoan();
    const installment = loan.installments[1]; // PARTIAL, pendingPrincipal=200000
    const onClose = jest.fn();
    const onSuccess = jest.fn();

    render(
      <PayLoanInstallmentModal
        isOpen={true}
        onClose={onClose}
        loan={loan}
        installment={installment}
        accounts={sampleAccounts}
        onSuccess={onSuccess}
      />,
    );

    // Partial principal notice
    fireEvent.change(screen.getByLabelText(/Capital \(₲\)/i), { target: { value: '100000' } });
    expect(screen.getByText(/abono parcial/i)).toBeInTheDocument();

    // Exceeds pending notice
    fireEvent.change(screen.getByLabelText(/Capital \(₲\)/i), { target: { value: '999999' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/supera el pendiente/i);
    expect(screen.getByRole('button', { name: 'Confirmar pago' })).toBeDisabled();

    // Restore planned
    fireEvent.click(screen.getByRole('button', { name: /Restaurar previsto/i }));
    expect(screen.getByRole('button', { name: 'Confirmar pago' })).not.toBeDisabled();

    // Remove a plan charge -> Agregar cargo opens menu -> Escape closes menu first
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Seguro' }));
    fireEvent.click(screen.getByRole('button', { name: /Agregar cargo/i }));
    expect(screen.getByTestId('add-charge-menu')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('add-charge-menu')).not.toBeInTheDocument();

    // Re-add omitted plan charge
    fireEvent.click(screen.getByRole('button', { name: /Agregar cargo/i }));
    fireEvent.click(screen.getByRole('button', { name: /Seguro/i }));
    expect(screen.getByTestId('plan-charge-row-col-seg')).toBeInTheDocument();

    // Now no omitted plan charges -> Agregar cargo adds extra charge directly
    fireEvent.click(screen.getByRole('button', { name: /Agregar cargo/i }));
    expect(screen.getByTestId('extra-charge-row-1')).toBeInTheDocument();

    // Validation: empty label
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    expect(screen.getByText(/Ingresá un concepto/i)).toBeInTheDocument();

    // Validation: amount <= 0
    fireEvent.change(screen.getByLabelText('Concepto cargo puntual 1'), {
      target: { value: 'Mora' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    expect(screen.getByText(/debe ser mayor a 0/i)).toBeInTheDocument();

    // Valid extra charge -> submit error -> Ctrl+Enter success
    fireEvent.change(screen.getByLabelText('Monto cargo puntual 1'), { target: { value: '5000' } });
    (api.loans.payInstallment as jest.Mock).mockRejectedValueOnce(new Error('Pay fail'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => expect(screen.getByText('Pay fail')).toBeInTheDocument());

    (api.loans.payInstallment as jest.Mock).mockResolvedValueOnce(loan);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Confirmar pago' })).not.toBeDisabled(),
    );
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
    expect(onClose).toHaveBeenCalled();

    // Quick create payment account
    fireEvent.click(screen.getByRole('button', { name: /QuickAcc:Cuenta de pago/i }));
    fireEvent.click(screen.getByRole('button', { name: 'ConfirmQuickAcc' }));
    await waitFor(() => expect(api.accounts.summary).toHaveBeenCalled());
  });
});

describe('LoanPlanForm Coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.loans.create as jest.Mock).mockResolvedValue(makeEditLoan());
    (api.loans.updatePlan as jest.Mock).mockResolvedValue(makeEditLoan());
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });
  });

  test('create mode covers currency switch, ONGOING mode, calc recalc/undo, column drawer, row add/remove, and submit', async () => {
    render(
      <LoanPlanForm
        mode="create"
        accounts={sampleAccounts}
        currencies={[pygCurrency, usdCurrency]}
      />,
    );

    // Switch currency to USD
    fireEvent.change(screen.getByLabelText('Moneda *'), { target: { value: 'cur-usd' } });

    // Switch to ONGOING mode & select start installment
    fireEvent.click(screen.getByRole('button', { name: /Ya lo venía pagando/i }));
    fireEvent.change(screen.getByLabelText('Registrar desde cuota'), { target: { value: '3' } });

    // Calculator validation (principal = 0) & valid recalc + undo toast
    fireEvent.change(screen.getByLabelText(/Monto original/i), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /Recalcular tabla/i }));
    expect(screen.getByText(/mayor a 0/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Monto original/i), { target: { value: '5000' } });
    expect(screen.getByText(/Pendiente de aplicar/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Aplicar calculadora ahora/i }));
    fireEvent.click(screen.getByRole('button', { name: /Deshacer/i }));

    // Add column via drawer & remove it
    fireEvent.click(screen.getByRole('button', { name: /Agregar columna de cargo/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar columna' }));
    fireEvent.click(screen.getByRole('button', { name: /Quitar columna Seguro de Vida/i }));

    // Add row & remove row
    fireEvent.click(screen.getByRole('button', { name: /Agregar cuota al final/i }));
    fireEvent.click(screen.getByRole('button', { name: /Quitar cuota #13/i }));

    // Submit validation (empty name)
    fireEvent.change(screen.getByLabelText('Nombre del préstamo *'), { target: { value: '   ' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar Préstamo' }).closest('form')!);
    expect(screen.getByText(/Ingresá un nombre/i)).toBeInTheDocument();

    // Valid submit -> API error -> success
    fireEvent.change(screen.getByLabelText('Nombre del préstamo *'), {
      target: { value: 'Préstamo Nuevo' },
    });
    (api.loans.create as jest.Mock).mockRejectedValueOnce(new Error('Create fail'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Préstamo' }));
    await waitFor(() => expect(screen.getByText('Create fail')).toBeInTheDocument());

    (api.loans.create as jest.Mock).mockResolvedValueOnce(makeEditLoan());
    fireEvent.click(screen.getByRole('button', { name: 'Guardar Préstamo' }));
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith('/loans/loan-1'));
  });

  test('edit mode covers prepay intent, paid/pending filter, capital delta panel (increase & decrease), reset, and submit', async () => {
    render(
      <LoanPlanForm
        mode="edit"
        initialLoan={makeEditLoan()}
        initialIntent="prepay"
        accounts={sampleAccounts}
        currencies={[pygCurrency]}
      />,
    );

    expect(screen.getByText(/Adelanto de capital:/i)).toBeInTheDocument();

    // Filter tabs: show paid rows
    fireEvent.click(screen.getByRole('tab', { name: 'Incluir pagadas' }));
    expect(screen.getByText('Pagada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Solo pendientes' }));

    // Decrease capital in row #3 -> triggers CapitalDeltaPanel (decrease)
    fireEvent.change(screen.getByLabelText('Capital cuota #3'), { target: { value: '200000' } });
    expect(screen.getByText(/El capital pendiente cambió en -/i)).toBeInTheDocument();

    // Select CATEGORY & CAPITAL_ADJUSTMENT
    fireEvent.click(screen.getByRole('button', { name: /Descuento o quita a favor/i }));
    fireEvent.click(screen.getByRole('button', { name: /Ajuste contra Capital/i }));

    // Increase capital in row #3 -> triggers CapitalDeltaPanel (increase)
    fireEvent.change(screen.getByLabelText('Capital cuota #3'), { target: { value: '600000' } });
    expect(screen.getByText(/El capital pendiente cambió en \+/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Gasto sumado a la deuda/i }));
    fireEvent.click(screen.getByRole('button', { name: /Ingresó dinero a mi cuenta/i }));

    // Recalculate in edit mode preserving paid/partial + undo
    fireEvent.click(screen.getByRole('button', { name: /Recalcular tabla/i }));
    fireEvent.click(screen.getByRole('button', { name: /Deshacer/i }));

    // Restore initial values
    fireEvent.click(screen.getByRole('button', { name: /Restaurar valores iniciales/i }));

    // Submit edit
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios del préstamo' }));
    await waitFor(() => expect(api.loans.updatePlan).toHaveBeenCalled());
    expect(mockPush).toHaveBeenCalledWith('/loans/loan-1');
  });
});
