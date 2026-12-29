import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  AccountType,
  CreditCardDetailResponse,
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
  CreditCardMovementDto,
  CreditCardStatementDetailDto,
  CreditCardStatementSummaryDto,
} from '@sistema-contable/shared';
import { AdjustStatementWorkspace } from '../components/credit-cards/AdjustStatementWorkspace';
import { CreditCardInstallmentWizard } from '../components/credit-cards/CreditCardInstallmentWizard';
import { InstallmentPlanDetailWorkspace } from '../components/credit-cards/InstallmentPlanDetailWorkspace';
import CreditCardDetailPage from '../app/credit-cards/[id]/page';
import { api } from '../services/api';
import type { AccountOption } from '../types/account';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
  useParams: () => ({ id: 'cc-1' }),
  useSearchParams: () => mockSearchParams,
}));

jest.mock('../services/api', () => ({
  api: {
    creditCards: {
      get: jest.fn(),
      update: jest.fn(),
      archive: jest.fn(),
      reactivate: jest.fn(),
      delete: jest.fn(),
      recordPayment: jest.fn(),
      recordRefund: jest.fn(),
      setTransactionCycleOverride: jest.fn(),
      adjustStatement: jest.fn(),
      createInstallmentPlan: jest.fn(),
      updateInstallmentPlan: jest.fn(),
      deleteInstallmentPlan: jest.fn(),
      cancelPendingInstallments: jest.fn(),
      getPaymentPlan: jest.fn(),
      upsertPaymentPlan: jest.fn(),
    },
    transactions: {
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    accounts: {
      summary: jest.fn(),
    },
  },
}));

jest.mock('../components/transactions/AccountPickerSheet', () => ({
  __esModule: true,
  default: ({
    label,
    placeholder,
    selectedAccountId,
    onSelect,
    accounts,
  }: {
    label?: string;
    placeholder?: string;
    selectedAccountId: string;
    onSelect: (acc: AccountOption) => void;
    accounts: AccountOption[];
  }) => (
    <select
      aria-label={label || placeholder || 'picker'}
      value={selectedAccountId}
      onChange={(e) => {
        const found = accounts.find((a) => a.id === e.target.value);
        if (found) onSelect(found);
      }}
    >
      <option value="">Seleccionar...</option>
      {accounts.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name}
        </option>
      ))}
    </select>
  ),
}));

jest.mock('../components/credit-cards/RecordCardPaymentModal', () => ({
  RecordCardPaymentModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <div data-testid="mock-payment-modal">
        <button type="button" onClick={onClose}>
          ClosePayModal
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/credit-cards/RecordCardRefundModal', () => ({
  RecordCardRefundModal: ({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) =>
    isOpen ? (
      <div data-testid="mock-refund-modal">
        <button type="button" onClick={onClose}>
          CloseRefundModal
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/credit-cards/CancelPendingInstallmentsModal', () => ({
  CancelPendingInstallmentsModal: ({
    isOpen,
    onClose,
    onSubmit,
    plan,
  }: {
    isOpen: boolean;
    onClose: () => void;
    onSubmit: (planId: string, payload: Record<string, unknown>) => Promise<void>;
    plan: { id: string };
  }) =>
    isOpen ? (
      <div data-testid="mock-cancel-pending-modal">
        <button
          type="button"
          onClick={() =>
            void onSubmit(plan.id, {
              mode: 'REFUND',
              effectiveDate: '2026-12-10',
              includeBilledCapital: false,
              counterpartAccountId: 'acc-super',
              feeAmount: 0,
              feeExpenseAccountId: null,
            })
          }
        >
          ConfirmCancelPending
        </button>
        <button type="button" onClick={onClose}>
          CloseCancelPending
        </button>
      </div>
    ) : null,
}));

const sampleAccounts: AccountOption[] = [
  {
    id: 'acc-bank',
    name: 'Banco Itaú',
    type: AccountType.ASSET,
    isCashOrBank: true,
    status: 'ACTIVE',
    balance: 10000000,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    rateToBase: 1,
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
    rateToBase: 1,
  },
  {
    id: 'acc-super',
    name: 'Supermercado',
    type: AccountType.EXPENSE,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    rateToBase: 1,
  },
  {
    id: 'acc-inc',
    name: 'Otros Ingresos',
    type: AccountType.INCOME,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    rateToBase: 1,
  },
];

const closedCycle: CreditCardStatementSummaryDto = {
  id: 'st-sep',
  period: '2026-09',
  label: 'Setiembre 2026',
  closingDate: '2026-09-24',
  dueDate: '2026-10-10',
  nextClosingDate: null,
  nextDueDate: null,
  minimumPayment: null,
  derivedStatus: 'CLOSED',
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
};

const closedOctCycle: CreditCardStatementSummaryDto = {
  ...closedCycle,
  id: 'st-oct',
  period: '2026-10',
  label: 'Octubre 2026',
  closingDate: '2026-10-24',
  dueDate: '2026-11-10',
  derivedStatus: 'CLOSED',
};

const currentCycle: CreditCardStatementSummaryDto = {
  ...closedCycle,
  id: 'st-nov',
  period: '2026-11',
  label: 'Noviembre 2026',
  closingDate: '2026-11-24',
  dueDate: '2026-12-10',
  derivedStatus: 'CLOSED',
  financialCharges: 20000,
  totalStatement: 320000,
  refundsAndCredits: -50000,
};

const openCycle: CreditCardStatementSummaryDto = {
  ...closedCycle,
  id: 'st-dec',
  period: '2026-12',
  label: 'Diciembre 2026',
  closingDate: '2026-12-24',
  dueDate: '2027-01-10',
  derivedStatus: 'OPEN',
};

const baseMovements: CreditCardMovementDto[] = [
  {
    id: 'mv-1',
    transactionId: 'tx-1',
    date: '2026-11-05',
    description: 'Compra Super',
    amount: 200000,
    kind: 'PURCHASE',
    originModule: 'MANUAL',
    counterpartAccountId: 'acc-super',
    counterpartAccountName: 'Supermercado',
    naturalPeriod: '2026-11',
    effectivePeriod: '2026-11',
    isOverridden: true,
    canDeferToNext: true,
    canRevertDefer: false,
    touchesCash: false,
    canEditInline: true,
    installmentId: null,
  },
  {
    id: 'mv-2',
    transactionId: null,
    date: '2026-11-10',
    description: 'Interés Cuota 1',
    amount: 20000,
    kind: 'INSTALLMENT_INTEREST',
    originModule: 'CREDIT_CARD',
    counterpartAccountId: 'acc-int',
    counterpartAccountName: 'Intereses Financieros',
    naturalPeriod: '2026-11',
    effectivePeriod: '2026-11',
    isOverridden: false,
    canDeferToNext: false,
    canRevertDefer: false,
    touchesCash: false,
    canEditInline: false,
    installmentId: 'inst-a1',
    interestPosted: false,
  },
  {
    id: 'mv-3',
    transactionId: 'tx-3',
    date: '2026-11-12',
    description: 'Devolución Tienda',
    amount: -50000,
    kind: 'REFUND',
    originModule: 'MANUAL',
    counterpartAccountId: 'acc-super',
    counterpartAccountName: 'Supermercado',
    naturalPeriod: '2026-11',
    effectivePeriod: '2026-11',
    isOverridden: false,
    canDeferToNext: false,
    canRevertDefer: true,
    touchesCash: false,
    canEditInline: true,
    installmentId: null,
  },
];

const baseCard: CreditCardListItemDto = {
  id: 'cc-1',
  name: 'Visa Itaú',
  currencyId: 'pyg',
  currencyCode: 'PYG',
  currencySymbol: '₲',
  decimalPlaces: 0,
  rateToBase: 1,
  liabilityAccountId: 'acc-cc-1',
  liabilityAccountName: 'Visa Itaú',
  defaultClosingDay: 24,
  defaultDueDay: 10,
  creditLimit: 5000000,
  openingDate: '2026-09-01',
  openingTransactionId: null,
  status: 'ACTIVE',
  activePeriod: '2026-11',
  activeStatement: currentCycle,
  totalDebt: 800000,
  totalDebtBase: 800000,
  availableCredit: 4200000,
  availableCreditBase: 4200000,
  utilizationPct: 88,
  futureInstallments: 300000,
  futureInstallmentsBase: 300000,
  activeInstallmentPlansCount: 1,
  canArchive: false,
  archiveBlockReason: 'Con deuda',
  canDelete: false,
  deleteBlockReason: 'Con movimientos',
  createdAt: '2026-09-01T00:00:00Z',
  openingBalanceRemaining: 500000,
};

function makeDetail(
  selectedOverride?: Partial<CreditCardStatementDetailDto>,
  cardOverride?: Partial<CreditCardListItemDto>,
): CreditCardDetailResponse {
  return {
    card: { ...baseCard, ...cardOverride },
    cycles: [closedCycle, closedOctCycle, currentCycle, openCycle],
    selectedCycle: { ...currentCycle, movements: baseMovements, ...selectedOverride },
    installmentPlans: [],
  };
}

const samplePlan: CreditCardInstallmentPlanDto = {
  id: 'plan-1',
  creditCardId: 'cc-1',
  purchaseTransactionId: 'tx-p1',
  description: 'Heladera',
  categoryAccountId: 'acc-super',
  categoryAccountName: 'Supermercado',
  interestExpenseAccountId: 'acc-int',
  interestExpenseAccountName: 'Intereses Financieros',
  purchaseDate: '2026-09-01',
  totalCapital: 300000,
  startInstallmentNumber: 1,
  installmentsCount: 3,
  remainingInstallmentsCount: 2,
  billedInstallmentsCount: 1,
  withInterest: false,
  isPreexisting: false,
  status: 'ACTIVE',
  terminatedAtDate: null,
  terminatedStatementPeriod: null,
  acceleratedCapitalAmount: null,
  refundedBilledCapital: null,
  decayFeeTransactionId: null,
  refundTransactionId: null,
  nextInstallmentPeriod: '2026-12',
  nextInstallmentNumber: 2,
  futureCapital: 200000,
  createdAt: '2026-09-01T00:00:00Z',
  installments: [
    {
      id: 'i-1',
      planId: 'plan-1',
      installmentNumber: 1,
      targetStatementPeriod: '2026-09',
      principalAmount: 100000,
      interestAmount: 0,
      status: 'SCHEDULED',
      interestTransactionId: null,
      interestPostingState: 'PENDING',
      isLocked: true,
    },
    {
      id: 'i-2',
      planId: 'plan-1',
      installmentNumber: 2,
      targetStatementPeriod: '2026-12',
      principalAmount: 100000,
      interestAmount: 0,
      status: 'SCHEDULED',
      interestTransactionId: null,
      interestPostingState: 'PENDING',
      isLocked: false,
    },
    {
      id: 'i-3',
      planId: 'plan-1',
      installmentNumber: 3,
      targetStatementPeriod: '2027-01',
      principalAmount: 100000,
      interestAmount: 0,
      status: 'SCHEDULED',
      interestTransactionId: null,
      interestPostingState: 'PENDING',
      isLocked: false,
    },
  ],
};

describe('AdjustStatementWorkspace Coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.creditCards.adjustStatement as jest.Mock).mockResolvedValue(makeDetail());
  });

  test('validates dates, closing charges, bank balance adjustment, submits via button and Ctrl+Enter', async () => {
    const onReload = jest.fn().mockResolvedValue(undefined);
    const onExitToCard = jest.fn();

    render(
      <AdjustStatementWorkspace
        detail={makeDetail({
          closingCharges: [
            { id: 'ch-1', concept: 'Mantenimiento', expenseAccountId: 'acc-int', amount: 15000 },
          ],
          balanceAdjustmentMeta: {
            bankTotal: 350000,
            calculatedTotal: 320000,
            delta: 30000,
            counterpartType: 'CAPITAL_ADJUSTMENT',
            counterpartAccountId: null,
          },
        })}
        accounts={sampleAccounts}
        period="2026-11"
        onReload={onReload}
        onExitToCard={onExitToCard}
      />,
    );

    expect(screen.getByRole('heading', { name: /Ajustar resumen/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Próximo cierre (opcional)')).toHaveValue('2026-12-24');
    expect(screen.getByLabelText('Próximo vencimiento (opcional)')).toHaveValue('2027-01-10');

    // Missing closing date / due date validation
    fireEvent.change(screen.getByLabelText('Fecha de cierre'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Indica las fechas de cierre y vencimiento.',
    );

    // Restore closing date, test dueDate < closingDate
    fireEvent.change(screen.getByLabelText('Fecha de cierre'), { target: { value: '2026-11-24' } });
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), {
      target: { value: '2026-11-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent('igual o posterior al cierre');

    // Fix due date, test nextClosingDate <= closingDate
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.change(screen.getByLabelText('Próximo cierre (opcional)'), {
      target: { value: '2026-11-20' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'El próximo cierre debe ser posterior al cierre de este resumen.',
    );

    // Fix nextClosingDate, test nextDueDate < nextClosingDate
    fireEvent.change(screen.getByLabelText('Próximo cierre (opcional)'), {
      target: { value: '2026-12-24' },
    });
    fireEvent.change(screen.getByLabelText('Próximo vencimiento (opcional)'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'El próximo vencimiento debe ser igual o posterior al próximo cierre.',
    );
    fireEvent.change(screen.getByLabelText('Próximo vencimiento (opcional)'), {
      target: { value: '2027-01-10' },
    });

    // Add a charge with amount but no concept -> validation error
    fireEvent.click(screen.getByRole('button', { name: 'Agregar cargo' }));
    fireEvent.change(screen.getByLabelText('Monto cargo 2'), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Cada cargo bancario debe tener un concepto.',
    );

    // Add concept and clear expense account -> validation error
    const conceptInputs = screen.getAllByPlaceholderText('Ej. Mantenimiento');
    fireEvent.change(conceptInputs[1], { target: { value: 'Seguro' } });
    const expenseSelects = screen.getAllByLabelText('Categoría de gasto');
    fireEvent.change(expenseSelects[1], { target: { value: '' } });
    // Note: mocked select ignores empty value, so remove bad charge directly
    fireEvent.click(screen.getByRole('button', { name: 'Quitar cargo 2' }));

    // Edit bank total & pick non-capital counterpart without account -> validation error
    fireEvent.change(screen.getByLabelText('Total según tu banco'), {
      target: { value: '400000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Gasto no registrado/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Selecciona una cuenta para reflejar el ajuste de saldo.',
    );

    // Pick counterpart account and submit via API error first
    fireEvent.click(screen.getByRole('button', { name: /Ajuste de saldo/i }));
    fireEvent.change(screen.getByLabelText('Pago mínimo (opcional)'), {
      target: { value: '50000' },
    });
    (api.creditCards.adjustStatement as jest.Mock).mockRejectedValueOnce(new Error('API fail'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('API fail');
      expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeEnabled();
    });

    // Submit via Ctrl+Enter
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await waitFor(() => {
      expect(api.creditCards.adjustStatement).toHaveBeenLastCalledWith(
        'cc-1',
        '2026-11',
        expect.objectContaining({
          closingDate: '2026-11-24',
          dueDate: '2026-12-10',
          nextClosingDate: '2026-12-24',
          nextDueDate: '2027-01-10',
          minimumPayment: 50000,
          balanceAdjustment: {
            bankTotal: 400000,
            counterpartType: 'CAPITAL_ADJUSTMENT',
            counterpartAccountId: null,
          },
        }),
      );
      expect(onReload).toHaveBeenCalledWith('2026-11');
      expect(onExitToCard).toHaveBeenCalled();
    });
  });

  test('disables controls when card is archived and allows toggle/cancel', () => {
    const onExitToCard = jest.fn();
    render(
      <AdjustStatementWorkspace
        detail={makeDetail({}, { status: 'INACTIVE' })}
        accounts={[]}
        period="2026-11"
        onReload={jest.fn()}
        onExitToCard={onExitToCard}
      />,
    );

    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled();
    expect(screen.getByLabelText('Fecha de cierre')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Agregar cargo' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onExitToCard).toHaveBeenCalled();
  });

  test('handles missing expense account validation and bank adjust toggle', () => {
    render(
      <AdjustStatementWorkspace
        detail={makeDetail({ balanceAdjustmentMeta: null, closingCharges: [] })}
        accounts={[]}
        period="2026-11"
        initialOpenAdjust={false}
        onReload={jest.fn()}
        onExitToCard={jest.fn()}
      />,
    );

    expect(screen.queryByLabelText('Total según tu banco')).not.toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('Ajustar al banco'));
    expect(screen.getByLabelText('Total según tu banco')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Agregar cargo' }));
    fireEvent.change(screen.getByPlaceholderText('Ej. Mantenimiento'), {
      target: { value: 'IVA' },
    });
    fireEvent.change(screen.getByLabelText('Monto cargo 1'), { target: { value: '3000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Selecciona una categoría de gasto para cada cargo bancario.',
    );
  });
});

describe('CreditCardInstallmentWizard Coverage', () => {
  test('validates NEW_PURCHASE, toggles base input and interest modes, edits Step 2, and resets auto', async () => {
    const onConfirm = jest.fn();
    render(
      <CreditCardInstallmentWizard
        mode="NEW_PURCHASE"
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
        defaultClosingDay={24}
        defaultDueDay={10}
        openCyclePeriod="2026-11"
        accounts={sampleAccounts}
        onCancel={jest.fn()}
        onConfirm={onConfirm}
      />,
    );

    // Empty description error
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/qué compraste/i);

    // Less than 2 installments error
    fireEvent.change(screen.getByLabelText('¿Qué compraste?'), { target: { value: 'TV' } });
    fireEvent.change(screen.getByLabelText('Cantidad de cuotas'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/al menos 2 cuotas/i);

    // Missing category error
    fireEvent.change(screen.getByLabelText('Cantidad de cuotas'), { target: { value: '3' } });
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/categoría de gasto/i);

    // Pick category, missing capital error
    fireEvent.change(screen.getByLabelText('Categoría'), { target: { value: 'acc-super' } });
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/monto total/i);

    // Enter capital, enable interest -> PMT missing error -> PMT too low warning
    fireEvent.change(screen.getByLabelText('Monto de la compra'), {
      target: { value: '300000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Sí, con interés' }));
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valor de cuota aprox/i);

    fireEvent.change(screen.getByLabelText('Valor de cuota aprox.'), {
      target: { value: '50000' },
    });
    expect(screen.getByText(/menor al capital ingresado/i)).toBeInTheDocument();

    // Switch to RATE
    fireEvent.click(screen.getByRole('button', { name: /Tasa anual aprox/i }));
    fireEvent.change(screen.getByLabelText(/Tasa anual aprox/i), { target: { value: '24' } });

    // Go to Step 2 preview
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByText('#1 / 3')).toBeInTheDocument();

    // Edit row 1 principal to 0 -> error on confirm
    fireEvent.change(screen.getByLabelText('Capital cuota 1'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cuotas' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/mayor a 0/i);

    // Edit interest & reset automatic
    fireEvent.change(screen.getByLabelText('Interés cuota 1'), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: /Recalcular automático/i }));

    // Confirm valid
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cuotas' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
  });

  test('supports PREEXISTING with closedOpeningStatement, PMT toggle, and ONLY_PMT / CAPITAL modes', () => {
    render(
      <CreditCardInstallmentWizard
        mode="PREEXISTING"
        currency={{ code: 'USD', symbol: '$', decimalPlaces: 2 }}
        defaultClosingDay={24}
        defaultDueDay={10}
        openCyclePeriod="2026-11"
        closedOpeningStatement={{
          period: '2026-10',
          closingDate: '2026-10-24',
          dueDate: '2026-11-10',
        }}
        onCancel={jest.fn()}
        onConfirm={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Extracto Octubre 2026/i }));
    fireEvent.click(screen.getByRole('button', { name: /Otro mes/i }));
    fireEvent.change(screen.getByLabelText(/¿Cuándo pagás la próxima cuota/i), {
      target: { value: '2026-12' },
    });

    fireEvent.change(screen.getByLabelText('¿Qué compraste?'), { target: { value: 'Celular' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sí, con interés' }));
    fireEvent.click(screen.getByRole('button', { name: /Capital pendiente/i }));
    fireEvent.change(screen.getByLabelText('Valor de cada cuota'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/capital pendiente/i);

    // Toggle base input to CAPITAL and back to PMT
    fireEvent.click(screen.getByRole('button', { name: /Usar monto total/i }));
    fireEvent.click(screen.getByRole('button', { name: /Usar valor cuota/i }));
  });
});

describe('InstallmentPlanDetailWorkspace Coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.creditCards.updateInstallmentPlan as jest.Mock).mockResolvedValue(makeDetail());
    (api.creditCards.deleteInstallmentPlan as jest.Mock).mockResolvedValue(undefined);
    (api.creditCards.cancelPendingInstallments as jest.Mock).mockResolvedValue(makeDetail());
  });

  test('supports editing rows, balancing capital, helper recalc/undo, locked rows, cancel pending modal, and saving', async () => {
    const onUpdated = jest.fn();
    render(
      <InstallmentPlanDetailWorkspace
        detail={makeDetail()}
        plan={samplePlan}
        accounts={sampleAccounts}
        onUpdated={onUpdated}
        onDeleted={jest.fn()}
      />,
    );

    // Show locked billed rows
    fireEvent.click(screen.getByRole('button', { name: /Incluir facturadas/i }));
    expect(screen.getAllByText('Facturada').length).toBeGreaterThan(0);

    // Edit principal to create negative diff, then balance last row
    fireEvent.change(screen.getByLabelText('Capital cuota 2'), { target: { value: '80000' } });
    expect(screen.getByText(/Faltan asignar/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cuadrar en última cuota' }));

    // Edit principal to create excessive positive diff where last row can't absorb it
    fireEvent.change(screen.getByLabelText('Capital cuota 2'), { target: { value: '300000' } });
    expect(screen.getByText(/Excede el capital/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cuadrar en última cuota' }));
    expect(screen.getByText(/No alcanza la última cuota/i)).toBeInTheDocument();

    // Discard dirty changes
    fireEvent.click(screen.getByRole('button', { name: 'Descartar' }));

    // Add row and remove row
    fireEvent.click(screen.getByRole('button', { name: 'Agregar cuota' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quitar cuota 4' }));

    // Helper recalc & undo
    fireEvent.click(screen.getByRole('button', { name: /Recalcular cuotas pendientes/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Con interés' }));
    fireEvent.click(screen.getByRole('button', { name: 'Usar cuota' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar a cuotas pendientes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));

    // Unified cancel pending installments modal
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar cuotas pendientes' }));
    expect(screen.getByTestId('mock-cancel-pending-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ConfirmCancelPending' }));
    await waitFor(() => expect(api.creditCards.cancelPendingInstallments).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('button', { name: 'CloseCancelPending' }));

    // Change description and save via Ctrl+Enter
    fireEvent.change(screen.getByLabelText('Descripción del plan'), {
      target: { value: 'Heladera Pro' },
    });
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(api.creditCards.updateInstallmentPlan).toHaveBeenCalled());
  });

  test('renders FINISHED plan without cancel pending button and supports delete confirmation flow', async () => {
    const onDeleted = jest.fn();
    render(
      <InstallmentPlanDetailWorkspace
        detail={makeDetail()}
        plan={{ ...samplePlan, status: 'FINISHED' }}
        accounts={sampleAccounts}
        onUpdated={jest.fn()}
        onDeleted={onDeleted}
      />,
    );

    expect(
      screen.queryByRole('button', { name: 'Cancelar cuotas pendientes' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar eliminación' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
  });
});

describe('CreditCardDetailPage Coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchParams = new URLSearchParams();
    (api.accounts.summary as jest.Mock).mockResolvedValue(sampleAccounts);
    (api.creditCards.getPaymentPlan as jest.Mock).mockResolvedValue({ items: [] });
  });

  test('renders error state when card fails to load', async () => {
    (api.creditCards.get as jest.Mock).mockRejectedValueOnce(new Error('Not found'));
    render(<CreditCardDetailPage />);
    await waitFor(() => expect(screen.getByText('Not found')).toBeInTheDocument());
  });

  test('renders KPIs (credit balance, high utilization, nextPaymentDue), tabs, modals, and wizards', async () => {
    mockSearchParams = new URLSearchParams('tab=installments&edit=balance');
    const detail = makeDetail(
      { derivedStatus: 'CLOSED', movements: [] },
      {
        totalDebt: -100000,
        utilizationPct: 90,
        creditLimit: 1000000,
        availableCredit: 100000,
        openingBalanceRemaining: 0,
        nextPaymentDue: {
          period: '2026-10',
          label: 'Octubre 2026',
          closingDate: '2026-10-24',
          dueDate: '2026-11-10',
          amount: 250000,
          amountBase: 250000,
          statementTotal: 250000,
          paidAmount: 50000,
          minimumPayment: null,
          derivedStatus: 'CLOSED',
          isOverdue: false,
        },
      },
    );
    detail.installmentPlans = [samplePlan];
    (api.creditCards.get as jest.Mock).mockResolvedValue(detail);
    (api.creditCards.createInstallmentPlan as jest.Mock).mockRejectedValueOnce(
      new Error('Wizard fail'),
    );

    render(<CreditCardDetailPage />);
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Visa Itaú' })).toBeInTheDocument(),
    );

    // Edit modal opened from ?edit=balance -> closing calls router.replace
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
    expect(mockReplace).toHaveBeenCalledWith('/credit-cards/cc-1?tab=installments');

    // KPIs (no pending close banner in Spec 03E)
    expect(screen.queryByText(/pendientes de cierre/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Extracto con cambios/i)).not.toBeInTheDocument();
    expect(screen.getByText('Saldo a favor')).toBeInTheDocument();
    expect(screen.getByText(/Ya pagado/i)).toBeInTheDocument();

    // Payment modal open/close
    fireEvent.click(screen.getByRole('button', { name: 'Pagar tarjeta' }));
    expect(screen.getByTestId('mock-payment-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'ClosePayModal' }));

    // Tab switching
    fireEvent.click(screen.getByRole('button', { name: 'Planificación' }));
    fireEvent.click(screen.getByRole('button', { name: 'Extractos y movimientos' }));
    fireEvent.click(screen.getByRole('button', { name: /Cuotas \(1\)/i }));

    // Open preexisting wizard with 0 openingBalanceRemaining notice
    fireEvent.click(screen.getByRole('button', { name: /Cuotas ya existentes/i }));
    expect(screen.getByText(/No queda saldo inicial disponible/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('¿Qué compraste?'), { target: { value: 'Silla' } });
    fireEvent.change(screen.getByLabelText('Valor de cada cuota'), { target: { value: '10000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar directo' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Wizard fail'));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar' }));
  });
});
