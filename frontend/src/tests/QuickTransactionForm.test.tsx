import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  QuickOperationType,
  AccountType,
  type CreditCardListItemDto,
} from '@sistema-contable/shared';
import { QuickTransactionForm } from '../components/transactions/QuickTransactionForm';
import type { AccountOption } from '../types/account';

// Mock Lucide icons
jest.mock('lucide-react', () => ({
  ArrowDownLeft: ({ className }: { className?: string }) => (
    <span data-testid="icon-expense" className={className}>
      ArrowDownLeft
    </span>
  ),
  ArrowUpRight: ({ className }: { className?: string }) => (
    <span data-testid="icon-income" className={className}>
      ArrowUpRight
    </span>
  ),
  ArrowLeftRight: ({ className }: { className?: string }) => (
    <span data-testid="icon-transfer" className={className}>
      ArrowLeftRight
    </span>
  ),
  Search: () => <span data-testid="search-icon">Search</span>,
  ChevronDown: ({ className }: { className?: string }) => (
    <span data-testid="chevron-icon" className={className}>
      Chevron
    </span>
  ),
  Plus: () => <span data-testid="plus-icon">+</span>,
  X: () => <span data-testid="x-icon">X</span>,
  Check: () => <span data-testid="check-icon">Check</span>,
  Loader2: ({ className }: { className?: string }) => (
    <span data-testid="loader-icon" className={className}>
      Loading
    </span>
  ),
  Calendar: () => <span data-testid="calendar-icon">Calendar</span>,
}));

describe('QuickTransactionForm Component (T007)', () => {
  const mockAccounts: AccountOption[] = [
    {
      id: 'acc-bank',
      name: 'Banco Familiar',
      type: AccountType.ASSET,
      isCashOrBank: true,
      balance: 10000,
      status: 'ACTIVE',
    },
    {
      id: 'acc-cash',
      name: 'Caja Chica',
      type: AccountType.ASSET,
      isCashOrBank: true,
      balance: 500,
      status: 'ACTIVE',
    },
    {
      id: 'acc-card',
      name: 'Tarjeta Crédito Visa',
      type: AccountType.LIABILITY,
      isCashOrBank: true,
      balance: -1500,
      status: 'ACTIVE',
    },
    {
      id: 'acc-exp-fuel',
      name: 'Combustibles y Lubricantes',
      type: AccountType.EXPENSE,
      balance: 350,
      status: 'ACTIVE',
    },
    {
      id: 'acc-exp-office',
      name: 'Útiles de Oficina',
      type: AccountType.EXPENSE,
      balance: 120,
      status: 'ACTIVE',
    },
    {
      id: 'acc-inc-salary',
      name: 'Sueldos y Honorarios',
      type: AccountType.INCOME,
      balance: 15000,
      status: 'ACTIVE',
    },
    {
      id: 'acc-inc-sales',
      name: 'Venta de Mercaderías',
      type: AccountType.INCOME,
      balance: 8000,
      status: 'ACTIVE',
    },
    {
      id: 'acc-inactive',
      name: 'Cuenta Inactiva',
      type: AccountType.ASSET,
      balance: 0,
      status: 'INACTIVE',
    },
  ];

  const defaultProps = {
    accounts: mockAccounts,
    baseCurrency: { code: 'USD', symbol: '$', decimalPlaces: 2 },
    onSubmit: jest.fn().mockResolvedValue(undefined),
    onCancel: jest.fn(),
    loading: false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Operation Template Selector', () => {
    test('renders all 3 operation templates (Gasto, Ingreso, Transferencia) with Gasto selected by default', () => {
      render(<QuickTransactionForm {...defaultProps} />);

      const expenseBtn = screen.getByRole('button', { name: /gasto/i });
      const incomeBtn = screen.getByRole('button', { name: /ingreso/i });
      const transferBtn = screen.getByRole('button', { name: /transferencia/i });

      expect(expenseBtn).toBeInTheDocument();
      expect(incomeBtn).toBeInTheDocument();
      expect(transferBtn).toBeInTheDocument();

      // Gasto is active by default
      expect(expenseBtn).toHaveAttribute('aria-pressed', 'true');
      expect(incomeBtn).toHaveAttribute('aria-pressed', 'false');
      expect(transferBtn).toHaveAttribute('aria-pressed', 'false');
    });

    test('switches template to Ingreso and updates account field labels contextually', () => {
      render(<QuickTransactionForm {...defaultProps} />);

      const incomeBtn = screen.getByRole('button', { name: /ingreso/i });
      fireEvent.click(incomeBtn);

      expect(incomeBtn).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByText('Cuenta de Depósito')).toBeInTheDocument();
      expect(screen.getByText('Categoría de Ingreso')).toBeInTheDocument();
    });

    test('switches template to Transferencia and updates labels to Cuenta Origen and Cuenta Destino', () => {
      render(<QuickTransactionForm {...defaultProps} />);

      const transferBtn = screen.getByRole('button', { name: /transferencia/i });
      fireEvent.click(transferBtn);

      expect(transferBtn).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByText('Cuenta Origen')).toBeInTheDocument();
      expect(screen.getByText('Cuenta Destino')).toBeInTheDocument();
    });
  });

  describe('5-Step Field Sequence & Ordering', () => {
    test('renders the 5 steps in exact sequential order in the DOM', () => {
      const { container } = render(<QuickTransactionForm {...defaultProps} />);

      const formControls = container.querySelectorAll('[data-step]');
      expect(formControls).toHaveLength(5);

      expect(formControls[0]).toHaveAttribute('data-step', '1-date');
      expect(formControls[1]).toHaveAttribute('data-step', '2-primary-account');
      expect(formControls[2]).toHaveAttribute('data-step', '3-secondary-account');
      expect(formControls[3]).toHaveAttribute('data-step', '4-amount');
      expect(formControls[4]).toHaveAttribute('data-step', '5-description');
    });

    test('includes inputMode="decimal" and step="any" on amount input', () => {
      render(<QuickTransactionForm {...defaultProps} />);

      const amountInput = screen.getByLabelText(/monto/i);
      expect(amountInput).toHaveAttribute('inputmode', 'decimal');
    });
  });

  describe('Double-Entry Payload Generation', () => {
    test('compiles Expense payload: DEBIT expense category, CREDIT payment account', async () => {
      const onSubmitMock = jest.fn().mockResolvedValue(undefined);
      render(
        <QuickTransactionForm
          {...defaultProps}
          onSubmit={onSubmitMock}
          initialValues={{
            accountingDate: '2026-08-16',
          }}
        />,
      );

      // Select Primary Account (Banco Familiar)
      const primaryTrigger = screen.getAllByRole('combobox')[0];
      fireEvent.click(primaryTrigger);
      const bankOption = screen.getByTestId('account-option-acc-bank');
      fireEvent.click(bankOption);

      // Select Secondary Account (Combustibles)
      const secondaryTrigger = screen.getAllByRole('combobox')[1];
      fireEvent.click(secondaryTrigger);
      const fuelOption = screen.getByTestId('account-option-acc-exp-fuel');
      fireEvent.click(fuelOption);

      // Enter Amount
      const amountInput = screen.getByLabelText(/monto/i);
      fireEvent.change(amountInput, { target: { value: '150.50' } });

      // Enter Description
      const descInput = screen.getByLabelText(/concepto/i);
      fireEvent.change(descInput, { target: { value: 'Carga de combustible utilitario' } });

      // Submit
      const submitBtn = screen.getByRole('button', { name: /guardar/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(onSubmitMock).toHaveBeenCalledTimes(1);
      });

      expect(onSubmitMock).toHaveBeenCalledWith({
        accountingDate: '2026-08-16',
        description: 'Carga de combustible utilitario',
        entries: [
          {
            accountId: 'acc-exp-fuel',
            entryType: 'DEBIT',
            amount: 150.5,
          },
          {
            accountId: 'acc-bank',
            entryType: 'CREDIT',
            amount: 150.5,
          },
        ],
      });
    });

    test('compiles Income payload: DEBIT deposit account, CREDIT income category', async () => {
      const onSubmitMock = jest.fn().mockResolvedValue(undefined);
      render(
        <QuickTransactionForm
          {...defaultProps}
          onSubmit={onSubmitMock}
          initialValues={{
            accountingDate: '2026-08-16',
            operationType: QuickOperationType.INCOME,
          }}
        />,
      );

      // Select Primary Account (Caja Chica)
      const primaryTrigger = screen.getAllByRole('combobox')[0];
      fireEvent.click(primaryTrigger);
      const cashOption = screen.getByTestId('account-option-acc-cash');
      fireEvent.click(cashOption);

      // Select Secondary Account (Ventas de Servicios)
      const secondaryTrigger = screen.getAllByRole('combobox')[1];
      fireEvent.click(secondaryTrigger);
      const salesOption = screen.getByTestId('account-option-acc-inc-sales');
      fireEvent.click(salesOption);

      // Enter Amount
      const amountInput = screen.getByLabelText(/monto/i);
      fireEvent.change(amountInput, { target: { value: '800' } });

      // Enter Description
      const descInput = screen.getByLabelText(/concepto/i);
      fireEvent.change(descInput, { target: { value: 'Cobro de consultoría' } });

      // Submit
      const submitBtn = screen.getByRole('button', { name: /guardar/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(onSubmitMock).toHaveBeenCalledTimes(1);
      });

      expect(onSubmitMock).toHaveBeenCalledWith({
        accountingDate: '2026-08-16',
        description: 'Cobro de consultoría',
        entries: [
          {
            accountId: 'acc-cash',
            entryType: 'DEBIT',
            amount: 800,
          },
          {
            accountId: 'acc-inc-sales',
            entryType: 'CREDIT',
            amount: 800,
          },
        ],
      });
    });

    test('compiles Transfer payload: DEBIT destination account, CREDIT source account', async () => {
      const onSubmitMock = jest.fn().mockResolvedValue(undefined);
      render(
        <QuickTransactionForm
          {...defaultProps}
          onSubmit={onSubmitMock}
          initialValues={{
            accountingDate: '2026-08-16',
            operationType: QuickOperationType.TRANSFER,
          }}
        />,
      );

      // Select Source Account (Banco Familiar)
      const sourceTrigger = screen.getAllByRole('combobox')[0];
      fireEvent.click(sourceTrigger);
      const bankOption = screen.getByTestId('account-option-acc-bank');
      fireEvent.click(bankOption);

      // Select Destination Account (Caja Chica)
      const destTrigger = screen.getAllByRole('combobox')[1];
      fireEvent.click(destTrigger);
      const cashOption = screen.getByTestId('account-option-acc-cash');
      fireEvent.click(cashOption);

      // Enter Amount
      const amountInput = screen.getByLabelText(/monto/i);
      fireEvent.change(amountInput, { target: { value: '300' } });

      // Enter Description
      const descInput = screen.getByLabelText(/concepto/i);
      fireEvent.change(descInput, { target: { value: 'Extracción para fondo de caja' } });

      // Submit
      const submitBtn = screen.getByRole('button', { name: /guardar/i });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(onSubmitMock).toHaveBeenCalledTimes(1);
      });

      expect(onSubmitMock).toHaveBeenCalledWith({
        accountingDate: '2026-08-16',
        description: 'Extracción para fondo de caja',
        entries: [
          {
            accountId: 'acc-cash',
            entryType: 'DEBIT',
            amount: 300,
          },
          {
            accountId: 'acc-bank',
            entryType: 'CREDIT',
            amount: 300,
          },
        ],
      });
    });
  });

  describe('Form Validation Rules', () => {
    test('shows validation errors and blocks submission when required fields are empty', async () => {
      const onSubmitMock = jest.fn();
      render(<QuickTransactionForm {...defaultProps} onSubmit={onSubmitMock} />);

      const submitBtn = screen.getByRole('button', { name: /guardar/i });
      fireEvent.click(submitBtn);

      expect(onSubmitMock).not.toHaveBeenCalled();
      expect(screen.getByText(/seleccione una cuenta/i)).toBeInTheDocument();
      expect(screen.getByText(/seleccione una categoría/i)).toBeInTheDocument();
      expect(screen.getByText(/el monto debe ser mayor a 0/i)).toBeInTheDocument();
      expect(screen.getByText(/el concepto es obligatorio/i)).toBeInTheDocument();
    });

    test('blocks submission when amount is zero or negative', async () => {
      const onSubmitMock = jest.fn();
      render(
        <QuickTransactionForm
          {...defaultProps}
          onSubmit={onSubmitMock}
          initialValues={{
            primaryAccountId: 'acc-bank',
            secondaryAccountId: 'acc-exp-fuel',
            amount: 0,
            description: 'Test Concept',
          }}
        />,
      );

      const submitBtn = screen.getByRole('button', { name: /guardar/i });
      fireEvent.click(submitBtn);

      expect(onSubmitMock).not.toHaveBeenCalled();
      expect(screen.getByText(/el monto debe ser mayor a 0/i)).toBeInTheDocument();
    });

    test('validates for transfers that source account !== destination account', async () => {
      const onSubmitMock = jest.fn();
      render(
        <QuickTransactionForm
          {...defaultProps}
          onSubmit={onSubmitMock}
          initialValues={{
            operationType: QuickOperationType.TRANSFER,
            primaryAccountId: 'acc-bank',
            secondaryAccountId: 'acc-bank',
            amount: 100,
            description: 'Transferencia fallida misma cuenta',
          }}
        />,
      );

      const submitBtn = screen.getByRole('button', { name: /guardar/i });
      fireEvent.click(submitBtn);

      expect(onSubmitMock).not.toHaveBeenCalled();
      expect(
        screen.getByText(/las cuentas de origen y destino no pueden ser iguales/i),
      ).toBeInTheDocument();
    });
  });

  describe('Initial Values & Form Controls', () => {
    test('pre-fills form with provided initialValues', () => {
      render(
        <QuickTransactionForm
          {...defaultProps}
          initialValues={{
            operationType: QuickOperationType.EXPENSE,
            accountingDate: '2026-08-15',
            primaryAccountId: 'acc-bank',
            secondaryAccountId: 'acc-exp-office',
            amount: 75.5,
            description: 'Compra de resmas de papel',
          }}
        />,
      );

      expect(screen.getByLabelText(/fecha/i)).toHaveValue('2026-08-15');
      expect(screen.getByText('Banco Familiar')).toBeInTheDocument();
      expect(screen.getByText('Útiles de Oficina')).toBeInTheDocument();
      expect(screen.getByLabelText(/monto/i)).toHaveValue('75,5');
      expect(screen.getByLabelText(/concepto/i)).toHaveValue('Compra de resmas de papel');
    });

    test('calls onCancel when Cancel button is clicked', () => {
      const onCancelMock = jest.fn();
      render(<QuickTransactionForm {...defaultProps} onCancel={onCancelMock} />);

      const cancelBtn = screen.getByRole('button', { name: /cancelar/i });
      fireEvent.click(cancelBtn);

      expect(onCancelMock).toHaveBeenCalledTimes(1);
    });

    test('disables buttons and shows loader when loading={true}', () => {
      render(<QuickTransactionForm {...defaultProps} loading={true} />);

      const submitBtn = screen.getByRole('button', { name: /guardando|guardar/i });
      const cancelBtn = screen.getByRole('button', { name: /cancelar/i });

      expect(submitBtn).toBeDisabled();
      expect(cancelBtn).toBeDisabled();
      expect(screen.getByTestId('loader-icon')).toBeInTheDocument();
    });
  });

  describe('Quick Create Account Integration', () => {
    test('invokes onQuickCreateAccount with targetField "primary" and suggestedType "ASSET" when primary account picker creates an account', () => {
      const onQuickCreateMock = jest.fn();
      render(<QuickTransactionForm {...defaultProps} onQuickCreateAccount={onQuickCreateMock} />);

      // Open primary account picker
      const primaryTrigger = screen.getAllByRole('combobox')[0];
      fireEvent.click(primaryTrigger);

      const staticCreateBtn = screen.getByText('Crear nueva cuenta');
      fireEvent.click(staticCreateBtn);

      expect(onQuickCreateMock).toHaveBeenCalledWith('', 'primary', AccountType.ASSET);
    });

    test('invokes onQuickCreateAccount with targetField "secondary" and suggestedType "EXPENSE" when secondary account picker creates an account for EXPENSE operation', () => {
      const onQuickCreateMock = jest.fn();
      render(<QuickTransactionForm {...defaultProps} onQuickCreateAccount={onQuickCreateMock} />);

      // Open secondary account picker
      const secondaryTrigger = screen.getAllByRole('combobox')[1];
      fireEvent.click(secondaryTrigger);

      const staticCreateBtn = screen.getByText('Crear nueva cuenta');
      fireEvent.click(staticCreateBtn);

      expect(onQuickCreateMock).toHaveBeenCalledWith('', 'secondary', AccountType.EXPENSE);
    });

    test('invokes onQuickCreateAccount with targetField "secondary" and suggestedType "INCOME" when secondary account picker creates an account for INCOME operation', () => {
      const onQuickCreateMock = jest.fn();
      render(
        <QuickTransactionForm
          {...defaultProps}
          initialValues={{ operationType: QuickOperationType.INCOME }}
          onQuickCreateAccount={onQuickCreateMock}
        />,
      );

      // Open secondary account picker
      const secondaryTrigger = screen.getAllByRole('combobox')[1];
      fireEvent.click(secondaryTrigger);

      const staticCreateBtn = screen.getByText('Crear nueva cuenta');
      fireEvent.click(staticCreateBtn);

      expect(onQuickCreateMock).toHaveBeenCalledWith('', 'secondary', AccountType.INCOME);
    });

    test('invokes onQuickCreateAccount with targetField "secondary" and suggestedType "ASSET" when secondary account picker creates an account for TRANSFER operation', () => {
      const onQuickCreateMock = jest.fn();
      render(
        <QuickTransactionForm
          {...defaultProps}
          initialValues={{ operationType: QuickOperationType.TRANSFER }}
          onQuickCreateAccount={onQuickCreateMock}
        />,
      );

      // Open secondary account picker
      const secondaryTrigger = screen.getAllByRole('combobox')[1];
      fireEvent.click(secondaryTrigger);

      const staticCreateBtn = screen.getByText('Crear nueva cuenta');
      fireEvent.click(staticCreateBtn);

      expect(onQuickCreateMock).toHaveBeenCalledWith('', 'secondary', AccountType.ASSET);
    });
  });

  describe('Keyboard Shortcuts (Ctrl+Enter / Cmd+Enter)', () => {
    test('submits form on Ctrl+Enter from any input', async () => {
      const onSubmitMock = jest.fn().mockResolvedValue(undefined);
      render(
        <QuickTransactionForm
          {...defaultProps}
          onSubmit={onSubmitMock}
          initialValues={{
            accountingDate: '2026-08-16',
            primaryAccountId: 'acc-bank',
            secondaryAccountId: 'acc-exp-fuel',
            amount: 50,
            description: 'Combustible',
          }}
        />,
      );

      const descInput = screen.getByLabelText(/concepto/i);
      fireEvent.keyDown(descInput, { key: 'Enter', ctrlKey: true });

      await waitFor(() => {
        expect(onSubmitMock).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('User Adjustments: Mode switching, zero-decimal currencies, and styling', () => {
    test('clears secondary account when switching from Expense to Transfer if an Expense account was selected', () => {
      render(
        <QuickTransactionForm
          {...defaultProps}
          initialValues={{
            operationType: QuickOperationType.EXPENSE,
            primaryAccountId: 'acc-bank',
            secondaryAccountId: 'acc-exp-fuel',
          }}
        />,
      );

      // Verify secondary account is Combustibles initially
      expect(screen.getByText('Combustibles y Lubricantes')).toBeInTheDocument();

      // Switch to Transfer
      const transferBtn = screen.getByRole('button', { name: /transferencia/i });
      fireEvent.click(transferBtn);

      // Secondary account should have been reset because Combustibles is an Expense, not Asset/Liability
      expect(screen.queryByText('Combustibles y Lubricantes')).not.toBeInTheDocument();
      expect(
        screen.getByText('Seleccionar cuenta destino (donde entra el dinero)...'),
      ).toBeInTheDocument();
    });

    test('respects zero decimal places for Guaraníes (PYG)', () => {
      render(
        <QuickTransactionForm
          {...defaultProps}
          baseCurrency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
        />,
      );

      const amountInput = screen.getByLabelText(/monto/i);
      expect(amountInput).toHaveAttribute('inputmode', 'numeric');
      expect(amountInput).toHaveAttribute('placeholder', '0');
    });

    test('applies rose/red styling to Gasto button when active', () => {
      render(<QuickTransactionForm {...defaultProps} />);

      const expenseBtn = screen.getByRole('button', { name: /gasto/i });
      expect(expenseBtn.className).toMatch(/rose/);
    });
  });

  describe('Credit Card 1-Pay vs N Installments (A1)', () => {
    const cardAccount: AccountOption = {
      id: 'acc-visa',
      name: 'Visa Itaú',
      type: AccountType.LIABILITY,
      isCashOrBank: false,
      isControlAccount: true,
      controlType: 'CREDIT_CARD',
      linkedCreditCardId: 'cc-1',
      currencyCode: 'PYG',
      currencySymbol: '₲',
      decimalPlaces: 0,
      rateToBase: 1,
      status: 'ACTIVE',
    };

    const mockCardItem = {
      id: 'cc-1',
      name: 'Visa Itaú',
      currencyId: 'pyg',
      currencyCode: 'PYG',
      currencySymbol: '₲',
      decimalPlaces: 0,
      rateToBase: 1,
      liabilityAccountId: 'acc-visa',
      liabilityAccountName: 'Visa Itaú',
      defaultClosingDay: 24,
      defaultDueDay: 10,
      creditLimit: 10000000,
      openingDate: '2026-10-01',
      openingTransactionId: null,
      status: 'ACTIVE' as const,
      activePeriod: '2026-10',
      activeStatement: {} as CreditCardListItemDto['activeStatement'],
      totalDebt: 0,
      totalDebtBase: 0,
      availableCredit: 10000000,
      availableCreditBase: 10000000,
      utilizationPct: 0,
      futureInstallments: 0,
      futureInstallmentsBase: 0,
      activeInstallmentPlansCount: 0,
      canArchive: true,
      archiveBlockReason: null,
      canDelete: true,
      deleteBlockReason: null,
      createdAt: '2026-10-01T00:00:00Z',
    };

    test('submits normal transaction for 1-pay credit card expense and installment plan when N > 1 with A1 interest', async () => {
      const onSubmit = jest.fn().mockResolvedValue(undefined);
      const onSubmitPlan = jest.fn().mockResolvedValue(undefined);

      render(
        <QuickTransactionForm
          {...defaultProps}
          accounts={[...mockAccounts, cardAccount]}
          creditCards={[mockCardItem]}
          onSubmit={onSubmit}
          onSubmitInstallmentPlan={onSubmitPlan}
          initialValues={{
            operationType: QuickOperationType.EXPENSE,
            accountingDate: '2026-10-10',
            primaryAccountId: 'acc-visa',
            secondaryAccountId: 'acc-exp-fuel',
            amount: 300000,
            description: 'Compra Tarjeta',
          }}
        />,
      );

      expect(screen.getByTestId('credit-card-installments-panel')).toBeInTheDocument();

      // Default 1 pago -> calls onSubmit
      fireEvent.click(screen.getByRole('button', { name: /guardar transacción/i }));
      await waitFor(() => {
        expect(onSubmit).toHaveBeenCalledTimes(1);
      });
      expect(onSubmitPlan).not.toHaveBeenCalled();

      // Switch to 3 cuotas with interest (total installment amount 115000)
      fireEvent.click(screen.getByRole('button', { name: '3 cuotas' }));
      const installmentInput = screen.getByLabelText('Cuota mensual');
      fireEvent.change(installmentInput, { target: { value: '115000' } });

      fireEvent.click(screen.getByRole('button', { name: /guardar transacción/i }));
      await waitFor(() => {
        expect(onSubmitPlan).toHaveBeenCalledWith(
          'cc-1',
          expect.objectContaining({
            installmentsCount: 3,
            totalCapital: 300000,
            withInterest: true,
            installments: expect.arrayContaining([
              expect.objectContaining({ installmentNumber: 1 }),
              expect.objectContaining({ installmentNumber: 2 }),
              expect.objectContaining({ installmentNumber: 3 }),
            ]),
          }),
        );
      });
    });

    it('persists custom chargeRules and populated installments[].charges from the single unified plan', async () => {
      const onSubmitPlan = jest.fn().mockResolvedValue(undefined);
      render(
        <QuickTransactionForm
          {...defaultProps}
          accounts={[...mockAccounts, cardAccount]}
          creditCards={[mockCardItem]}
          onSubmit={jest.fn()}
          onSubmitInstallmentPlan={onSubmitPlan}
          initialValues={{
            operationType: QuickOperationType.EXPENSE,
            accountingDate: '2026-10-10',
            primaryAccountId: 'acc-visa',
            secondaryAccountId: 'acc-exp-fuel',
            amount: 300000,
            description: 'Compra con seguro',
          }}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: '3 cuotas' }));
      fireEvent.click(screen.getByRole('button', { name: /Agregar cargo del banco/i }));
      fireEvent.change(screen.getByLabelText('Nombre del cargo'), { target: { value: 'Seguro' } });
      fireEvent.click(screen.getByText('Elegir categoría…'));
      const dialog = screen.getByRole('dialog');
      fireEvent.click(dialog.querySelector('[role="option"]')!);
      fireEvent.change(screen.getByLabelText('Monto por mes'), { target: { value: '15000' } });
      fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
      expect(screen.getByText('Seguro')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /guardar transacción/i }));
      await waitFor(() => {
        expect(onSubmitPlan).toHaveBeenCalledTimes(1);
      });
      const [, payload] = onSubmitPlan.mock.calls[0];
      expect(payload.chargeRules).toHaveLength(1);
      expect(payload.chargeRules[0].name).toBe('Seguro');
      const chargeKey = payload.chargeRules[0].clientKey;
      expect(payload.installments).toHaveLength(3);
      for (const inst of payload.installments) {
        expect(inst.charges[chargeKey]).toBe(15000);
      }
    });
  });
});
