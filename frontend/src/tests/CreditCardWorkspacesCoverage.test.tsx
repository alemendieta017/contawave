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
import { StatementCloseWorkspace } from '../components/credit-cards/StatementCloseWorkspace';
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
      closeOrAdjustStatement: jest.fn(),
      createInstallmentPlan: jest.fn(),
      updateInstallmentPlan: jest.fn(),
      deleteInstallmentPlan: jest.fn(),
      decayInstallmentPlan: jest.fn(),
      refundInstallmentPlan: jest.fn(),
      undoInstallmentPlanTermination: jest.fn(),
      getPaymentPlan: jest.fn(),
      upsertPaymentPlan: jest.fn(),
    },
    transactions: {
      create: jest.fn(),
      update: jest.fn(),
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

jest.mock('../components/credit-cards/DecayInstallmentModal', () => ({
  DecayInstallmentModal: ({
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
      <div data-testid="mock-decay-modal">
        <button type="button" onClick={() => void onSubmit(plan.id, {})}>
          ConfirmDecay
        </button>
        <button type="button" onClick={onClose}>
          CloseDecay
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/credit-cards/RefundInstallmentModal', () => ({
  RefundInstallmentModal: ({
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
      <div data-testid="mock-plan-refund-modal">
        <button type="button" onClick={() => void onSubmit(plan.id, {})}>
          ConfirmPlanRefund
        </button>
        <button type="button" onClick={onClose}>
          ClosePlanRefund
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
  closedAt: '2026-09-25T10:00:00Z',
  closedByCatchup: false,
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

const pendingOlderCycle: CreditCardStatementSummaryDto = {
  ...closedCycle,
  id: 'st-oct',
  period: '2026-10',
  label: 'Octubre 2026',
  closingDate: '2026-10-24',
  dueDate: '2026-11-10',
  closedAt: null,
  derivedStatus: 'PENDING_CLOSE',
};

const pendingCurrentCycle: CreditCardStatementSummaryDto = {
  ...closedCycle,
  id: 'st-nov',
  period: '2026-11',
  label: 'Noviembre 2026',
  closingDate: '2026-11-24',
  dueDate: '2026-12-10',
  closedAt: null,
  derivedStatus: 'PENDING_CLOSE',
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
  closedAt: null,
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
    absorbedByCatchup: false,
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
    absorbedByCatchup: false,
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
    absorbedByCatchup: false,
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
  activeStatement: pendingCurrentCycle,
  pendingCloseCount: 2,
  pendingClosePeriods: ['2026-10', '2026-11'],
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
    cycles: [closedCycle, pendingOlderCycle, pendingCurrentCycle, openCycle],
    selectedCycle: { ...pendingCurrentCycle, movements: baseMovements, ...selectedOverride },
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
  canUndoTermination: false,
  nextInstallmentPeriod: '2026-10',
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
      absorbedByCatchup: false,
      isLocked: true,
    },
    {
      id: 'i-2',
      planId: 'plan-1',
      installmentNumber: 2,
      targetStatementPeriod: '2026-10',
      principalAmount: 100000,
      interestAmount: 0,
      status: 'SCHEDULED',
      interestTransactionId: null,
      absorbedByCatchup: false,
      isLocked: false,
    },
    {
      id: 'i-3',
      planId: 'plan-1',
      installmentNumber: 3,
      targetStatementPeriod: '2026-11',
      principalAmount: 100000,
      interestAmount: 0,
      status: 'SCHEDULED',
      interestTransactionId: null,
      absorbedByCatchup: false,
      isLocked: false,
    },
  ],
};

describe('StatementCloseWorkspace Coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.creditCards.closeOrAdjustStatement as jest.Mock).mockResolvedValue(makeDetail());
    (api.creditCards.setTransactionCycleOverride as jest.Mock).mockResolvedValue(undefined);
    (api.transactions.update as jest.Mock).mockResolvedValue(undefined);
    (api.transactions.create as jest.Mock).mockResolvedValue(undefined);
    (api.creditCards.recordPayment as jest.Mock).mockResolvedValue(undefined);
    (api.creditCards.recordRefund as jest.Mock).mockResolvedValue(undefined);
  });

  test('renders CLOSED adjustment state, handles search, defer/revert override, inline edit, and A1 interest edit', async () => {
    const onReload = jest.fn().mockResolvedValue(undefined);
    render(
      <StatementCloseWorkspace
        detail={makeDetail({ derivedStatus: 'CLOSED', closedAt: '2026-11-25T10:00:00Z' })}
        accounts={sampleAccounts}
        period="2026-11"
        onReload={onReload}
        onNavigatePeriod={jest.fn()}
        onExitToCard={jest.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: /Ajustar extracto/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Guardar cambios' })).toBeInTheDocument();
    expect(screen.getByText(/Movido desde Noviembre 2026/i)).toBeInTheDocument();

    // Search filters and shows empty state
    fireEvent.change(screen.getByPlaceholderText('Buscar movimiento...'), {
      target: { value: 'zzzzz' },
    });
    expect(screen.getByText('Sin movimientos en este período.')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText('Buscar movimiento...'), {
      target: { value: '' },
    });

    // Defer & revert cycle override
    fireEvent.click(screen.getByRole('button', { name: 'Pasar al próximo' }));
    await waitFor(() => expect(api.creditCards.setTransactionCycleOverride).toHaveBeenCalled());

    (api.creditCards.setTransactionCycleOverride as jest.Mock).mockRejectedValueOnce(
      new Error('Override error'),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Volver a este extracto' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Override error'));

    // Edit installment interest inline
    const editButtons = screen.getAllByRole('button', { name: 'Editar' });
    fireEvent.click(editButtons[1]); // mv-2 interest
    fireEvent.change(screen.getByLabelText('Interés cuota'), { target: { value: '30000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Listo' }));

    // Edit manual transaction inline: validation, cancel, save
    fireEvent.click(screen.getAllByRole('button', { name: 'Editar' })[0]);
    fireEvent.change(screen.getByLabelText('Descripción edición'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar movimiento' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/obligatorios/i);

    fireEvent.change(screen.getByLabelText('Descripción edición'), {
      target: { value: 'Super Editado' },
    });
    fireEvent.change(screen.getByLabelText('Monto edición'), { target: { value: '210000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar movimiento' }));
    await waitFor(() => expect(api.transactions.update).toHaveBeenCalled());
  });

  test('handles missing movement form for PURCHASE, PAYMENT, and REFUND plus errors', async () => {
    const onReload = jest.fn().mockResolvedValue(undefined);
    render(
      <StatementCloseWorkspace
        detail={makeDetail({ derivedStatus: 'CLOSED', closedAt: '2026-11-25T00:00:00Z' })}
        accounts={sampleAccounts}
        period="2026-11"
        onReload={onReload}
        onNavigatePeriod={jest.fn()}
        onExitToCard={jest.fn()}
      />,
    );

    expect(screen.getByRole('heading', { name: /Ajustar extracto/i })).toBeInTheDocument();

    // Missing movement validation error
    fireEvent.click(screen.getAllByRole('button', { name: 'Agregar movimiento' })[0]);
    fireEvent.submit(screen.getByPlaceholderText('Descripción o comercio').closest('form')!);
    fireEvent.change(screen.getByPlaceholderText('Descripción o comercio'), {
      target: { value: 'Farmacia' },
    });
    fireEvent.change(screen.getByPlaceholderText('Monto'), { target: { value: '50000' } });
    fireEvent.change(screen.getByLabelText('Categoría...'), { target: { value: 'acc-super' } });
    fireEvent.submit(screen.getByPlaceholderText('Descripción o comercio').closest('form')!);
    await waitFor(() => expect(api.transactions.create).toHaveBeenCalled());

    // PAYMENT missing movement
    fireEvent.click(screen.getByRole('button', { name: 'Agregar movimiento' }));
    fireEvent.change(screen.getByLabelText('Tipo de movimiento faltante'), {
      target: { value: 'PAYMENT' },
    });
    fireEvent.change(screen.getByPlaceholderText('Descripción o comercio'), {
      target: { value: 'Pago Banco' },
    });
    fireEvent.change(screen.getByPlaceholderText('Monto'), { target: { value: '100000' } });
    fireEvent.change(screen.getByLabelText('Cuenta bancaria...'), {
      target: { value: 'acc-bank' },
    });
    fireEvent.submit(screen.getByPlaceholderText('Descripción o comercio').closest('form')!);
    await waitFor(() => expect(api.creditCards.recordPayment).toHaveBeenCalled());

    // REFUND missing movement
    fireEvent.click(screen.getByRole('button', { name: 'Agregar movimiento' }));
    fireEvent.change(screen.getByLabelText('Tipo de movimiento faltante'), {
      target: { value: 'REFUND' },
    });
    fireEvent.change(screen.getByPlaceholderText('Descripción o comercio'), {
      target: { value: 'Reintegro promo' },
    });
    fireEvent.change(screen.getByPlaceholderText('Monto'), { target: { value: '20000' } });
    fireEvent.change(screen.getByLabelText('Categoría...'), { target: { value: 'acc-inc' } });
    fireEvent.submit(screen.getByPlaceholderText('Descripción o comercio').closest('form')!);
    await waitFor(() => expect(api.creditCards.recordRefund).toHaveBeenCalled());
  });

  test('handles closing charges, balance adjustment, validations, sequential mode, and Ctrl+Enter submit', async () => {
    const onNavigatePeriod = jest.fn();
    const onExitToCard = jest.fn();

    render(
      <StatementCloseWorkspace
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
        period="2026-10"
        sequentialMode={true}
        onReload={jest.fn()}
        onNavigatePeriod={onNavigatePeriod}
        onExitToCard={onExitToCard}
      />,
    );

    expect(screen.getByText(/Saltar a Noviembre 2026/i)).toBeInTheDocument();

    // Toggle next dates section
    fireEvent.click(screen.getByRole('button', { name: /Fechas del próximo mes/i }));
    fireEvent.click(screen.getByRole('button', { name: /Fechas del próximo mes/i }));

    // Add a charge with amount but no concept -> validation error
    fireEvent.click(screen.getByRole('button', { name: 'Agregar cargo' }));
    fireEvent.change(screen.getByLabelText('Monto cargo 2'), { target: { value: '5000' } });
    fireEvent.click(screen.getByRole('button', { name: /Cerrar y seguir con Noviembre 2026/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/concepto y cuenta de gasto/i);

    // Remove bad charge
    fireEvent.click(screen.getByRole('button', { name: 'Quitar cargo 2' }));

    // Due date before closing date validation
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), {
      target: { value: '2026-09-01' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Cerrar y seguir con Noviembre 2026/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/anterior al cierre/i);

    // Fix date (after closingDate 2026-11-24) and submit sequentially via button
    fireEvent.change(screen.getByLabelText('Fecha de vencimiento'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Cerrar y seguir con Noviembre 2026/i }));
    await waitFor(() => expect(onNavigatePeriod).toHaveBeenCalledWith('2026-11', true));

    // Cerrar y salir calls onExitToCard
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar y salir' }));
    await waitFor(() => expect(onExitToCard).toHaveBeenCalled());

    // Ctrl+Enter submits sequentially
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(onNavigatePeriod).toHaveBeenCalledTimes(2));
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
    (api.creditCards.undoInstallmentPlanTermination as jest.Mock).mockResolvedValue(makeDetail());
    (api.creditCards.decayInstallmentPlan as jest.Mock).mockResolvedValue(makeDetail());
    (api.creditCards.refundInstallmentPlan as jest.Mock).mockResolvedValue(makeDetail());
  });

  test('supports editing rows, balancing capital, helper recalc/undo, locked rows, modals, and saving', async () => {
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

    // Modals: decay & refund
    fireEvent.click(screen.getByRole('button', { name: 'Adelantar cuotas' }));
    fireEvent.click(screen.getByRole('button', { name: 'ConfirmDecay' }));
    await waitFor(() => expect(api.creditCards.decayInstallmentPlan).toHaveBeenCalled());

    fireEvent.click(screen.getByRole('button', { name: 'Devolución' }));
    fireEvent.click(screen.getByRole('button', { name: 'ConfirmPlanRefund' }));
    await waitFor(() => expect(api.creditCards.refundInstallmentPlan).toHaveBeenCalled());

    // Change description and save via Ctrl+Enter
    fireEvent.change(screen.getByLabelText('Descripción del plan'), {
      target: { value: 'Heladera Pro' },
    });
    fireEvent.keyDown(window, { key: 'Enter', ctrlKey: true });
    await waitFor(() => expect(api.creditCards.updateInstallmentPlan).toHaveBeenCalled());
  });

  test('supports undo termination and delete confirmation flow', async () => {
    const onDeleted = jest.fn();
    render(
      <InstallmentPlanDetailWorkspace
        detail={makeDetail()}
        plan={{ ...samplePlan, status: 'DECAYED', canUndoTermination: true }}
        accounts={sampleAccounts}
        onUpdated={jest.fn()}
        onDeleted={onDeleted}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Deshacer' }));
    await waitFor(() => expect(api.creditCards.undoInstallmentPlanTermination).toHaveBeenCalled());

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

  test('renders banners, KPIs (credit balance, high utilization, nextPaymentDue), tabs, modals, and wizards', async () => {
    mockSearchParams = new URLSearchParams('tab=installments&edit=balance');
    const detail = makeDetail(
      { derivedStatus: 'CLOSED', closedAt: '2026-11-25T10:00:00Z', movements: [] },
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

    // Banners & KPIs
    expect(screen.getByText(/2 extractos pendientes de cierre/i)).toBeInTheDocument();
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
