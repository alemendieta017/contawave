import React from 'react';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type {
  CreditCardListItemDto,
  CreditCardNextPaymentDueDto,
  CreditCardStatementSummaryDto,
  LoanDto,
  LoanInstallmentDto,
} from '@sistema-contable/shared';
import NewTransactionPage from '../app/transactions/new/page';
import BalanceSheetPage from '../app/reports/balance-sheet/page';
import LoansPage from '../app/loans/page';
import CreditCardsPage from '../app/credit-cards/page';
import { api } from '../services/api';

const mockPush = jest.fn();
let mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
  useSearchParams: () => mockSearchParams,
}));

jest.mock('next/link', () => {
  return function MockLink({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  };
});

jest.mock('../services/api', () => ({
  api: {
    accounts: {
      list: jest.fn(),
      summary: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
    transactions: {
      get: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    periods: {
      list: jest.fn(),
    },
    reports: {
      balanceSheet: jest.fn(),
    },
    loans: {
      list: jest.fn(),
    },
    creditCards: {
      list: jest.fn(),
      createInstallmentPlan: jest.fn(),
      reactivate: jest.fn(),
    },
  },
}));

// Lightweight test doubles for NewTransactionPage sub-components so page branches
// (callbacks, error mappings, controlled origins, confirm dialogs) are exercised directly.
jest.mock('../components/transactions', () => ({
  ModeSelector: ({
    currentMode,
    onModeChange,
  }: {
    currentMode: string;
    onModeChange: (m: string) => void;
  }) => (
    <div data-testid="mode-selector" data-mode={currentMode}>
      <button type="button" onClick={() => onModeChange('QUICK')}>
        MockTabQuick
      </button>
      <button type="button" onClick={() => onModeChange('FREE_JOURNAL')}>
        MockTabFree
      </button>
    </div>
  ),
  QuickTransactionForm: ({
    initialValues,
    initialInstallmentMode,
    onSubmit,
    onSubmitInstallmentPlan,
    onCancel,
    onQuickCreateAccount,
  }: {
    initialValues?: Record<string, unknown>;
    initialInstallmentMode?: boolean;
    onSubmit: (payload: unknown) => void;
    onSubmitInstallmentPlan: (cardId: string, payload: unknown) => void;
    onCancel: () => void;
    onQuickCreateAccount: (name: string, field: 'primary' | 'secondary', type?: string) => void;
  }) => (
    <div
      data-testid="quick-form"
      data-op={String(initialValues?.operationType ?? '')}
      data-primary={String(initialValues?.primaryAccountId ?? '')}
      data-secondary={String(initialValues?.secondaryAccountId ?? '')}
      data-installment={String(Boolean(initialInstallmentMode))}
    >
      <button
        type="button"
        onClick={() => onSubmit({ accountingDate: '2026-05-01', description: 'tx', entries: [] })}
      >
        MockQuickSubmit
      </button>
      <button
        type="button"
        onClick={() =>
          onSubmitInstallmentPlan('cc-1', {
            totalAmount: 1000,
            installmentsCount: 3,
            description: 'TV',
          })
        }
      >
        MockInstallmentSubmit
      </button>
      <button type="button" onClick={onCancel}>
        MockQuickCancel
      </button>
      <button type="button" onClick={() => onQuickCreateAccount('Caja Chica', 'primary', 'ASSET')}>
        MockQuickCreatePrimary
      </button>
      <button type="button" onClick={() => onQuickCreateAccount('Café', 'secondary', 'EXPENSE')}>
        MockQuickCreateSecondary
      </button>
    </div>
  ),
  FreeJournalEntryGrid: ({
    initialValues,
    onSubmit,
    onCancel,
    onQuickCreateAccount,
  }: {
    initialValues?: { lines?: Array<{ accountId: string }> };
    onSubmit: (payload: unknown) => void;
    onCancel: () => void;
    onQuickCreateAccount: (name: string, lineIndex: number, type?: string) => void;
  }) => (
    <div
      data-testid="free-journal-form"
      data-line0={initialValues?.lines?.[0]?.accountId ?? ''}
      data-line1={initialValues?.lines?.[1]?.accountId ?? ''}
    >
      <button
        type="button"
        onClick={() => onSubmit({ accountingDate: '2026-05-01', description: 'fj', entries: [] })}
      >
        MockFreeSubmit
      </button>
      <button type="button" onClick={onCancel}>
        MockFreeCancel
      </button>
      <button type="button" onClick={() => onQuickCreateAccount('Nueva Cuenta', 1, 'ASSET')}>
        MockFreeCreateLine1
      </button>
    </div>
  ),
}));

jest.mock('../components/AccountModal', () => ({
  __esModule: true,
  default: ({
    scope,
    onClose,
    onSuccess,
  }: {
    scope: string;
    onClose: () => void;
    onSuccess: (acc?: { id: string; name: string; type: string }) => void;
  }) => (
    <div data-testid="account-modal" data-scope={scope}>
      <button type="button" onClick={onClose}>
        MockAccountModalClose
      </button>
      <button
        type="button"
        onClick={() => onSuccess({ id: 'new-acc-99', name: 'Creada', type: 'ASSET' })}
      >
        MockAccountModalSaveNew
      </button>
      <button
        type="button"
        onClick={() => onSuccess({ id: 'acc-1', name: 'Existente', type: 'ASSET' })}
      >
        MockAccountModalSaveExisting
      </button>
    </div>
  ),
}));

jest.mock('../components/loans/PayLoanInstallmentModal', () => ({
  __esModule: true,
  default: ({
    isOpen,
    loan,
    onClose,
    onSuccess,
  }: {
    isOpen: boolean;
    loan: LoanDto;
    onClose: () => void;
    onSuccess: (updated: LoanDto) => void;
  }) =>
    isOpen ? (
      <div data-testid="pay-loan-modal" data-loan={loan.name}>
        <button type="button" onClick={() => onSuccess(loan)}>
          MockConfirmLoanPayment
        </button>
        <button type="button" onClick={onClose}>
          MockCloseLoanModal
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/loans/LoanToast', () => ({
  __esModule: true,
  default: ({
    toast,
    onDismiss,
  }: {
    toast: { id: number; message: string } | null;
    onDismiss: () => void;
  }) =>
    toast ? (
      <div data-testid="loan-toast">
        <span>{toast.message}</span>
        <button type="button" onClick={onDismiss}>
          MockDismissToast
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/credit-cards/NewCreditCardModal', () => ({
  NewCreditCardModal: ({
    isOpen,
    onClose,
    onCreated,
  }: {
    isOpen: boolean;
    onClose: () => void;
    onCreated: () => void;
  }) =>
    isOpen ? (
      <div data-testid="new-cc-modal">
        <button type="button" onClick={onCreated}>
          MockCreateCardSuccess
        </button>
        <button type="button" onClick={onClose}>
          MockCloseNewCardModal
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/credit-cards/RecordCardPaymentModal', () => ({
  RecordCardPaymentModal: ({
    isOpen,
    card,
    onClose,
    onSuccess,
  }: {
    isOpen: boolean;
    card: CreditCardListItemDto;
    onClose: () => void;
    onSuccess: () => void;
  }) =>
    isOpen ? (
      <div data-testid="pay-cc-modal" data-card={card.name}>
        <button type="button" onClick={onSuccess}>
          MockConfirmCardPayment
        </button>
        <button type="button" onClick={onClose}>
          MockClosePayCardModal
        </button>
      </div>
    ) : null,
}));

const sampleAccounts = [
  { id: 'acc-1', name: 'Efectivo', type: 'ASSET', status: 'ACTIVE', currencyId: 'cur-1' },
  { id: 'acc-2', name: 'Comida', type: 'EXPENSE', status: 'ACTIVE', currencyId: 'cur-1' },
  { id: 'acc-3', name: 'Banco', type: 'ASSET', status: 'ACTIVE', currencyId: 'cur-1' },
  { id: 'acc-4', name: 'Sueldo', type: 'INCOME', status: 'ACTIVE', currencyId: 'cur-1' },
  { id: 'acc-5', name: 'Tarjeta', type: 'LIABILITY', status: 'ACTIVE', currencyId: 'cur-1' },
  { id: 'acc-6', name: 'Inactiva', type: 'ASSET', status: 'INACTIVE', currencyId: 'cur-1' },
];

const sampleCurrencies = [
  { id: 'cur-1', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true },
];

const buildInstallment = (overrides: Partial<LoanInstallmentDto> = {}): LoanInstallmentDto => ({
  id: 'inst-1',
  loanId: 'loan-1',
  installmentNumber: 1,
  dueDate: '2026-05-15',
  principalAmount: 500000,
  paidPrincipal: 0,
  pendingPrincipal: 500000,
  charges: { 'col-int': 50000 },
  paidCharges: {},
  pendingCharges: { 'col-int': 50000 },
  scheduledTotal: 550000,
  paidTotal: 0,
  pendingTotal: 550000,
  status: 'PENDING',
  isOverdue: false,
  allocations: [],
  ...overrides,
});

const buildLoan = (overrides: Partial<LoanDto> = {}): LoanDto =>
  ({
    id: 'loan-1',
    name: 'Préstamo Vehicular',
    status: 'ACTIVE',
    currencyId: 'cur-1',
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    rateToBase: 1,
    liabilityAccountId: 'acc-5',
    liabilityAccountName: 'Banco Itaú',
    defaultPaymentAccountId: 'acc-3',
    defaultPaymentAccountName: 'Cuenta Corriente',
    initialPrincipal: 10000000,
    pendingPrincipal: 7000000,
    paidPrincipal: 3000000,
    annualRate: 12.5,
    progressPercent: 30,
    paidInstallmentsCount: 1,
    pendingInstallmentsCount: 2,
    totalInstallmentsCount: 3,
    chargeColumns: [
      {
        id: 'col-int',
        name: 'Interés',
        isActive: true,
        expenseAccountId: 'acc-2',
        expenseAccountName: 'Comida',
        sortOrder: 0,
        hasAllocations: false,
      },
    ],
    installments: [
      buildInstallment({ id: 'inst-paid', installmentNumber: 0, status: 'PAID', pendingTotal: 0 }),
      buildInstallment({ id: 'inst-1', installmentNumber: 1, dueDate: '2026-05-15' }),
      buildInstallment({ id: 'inst-2', installmentNumber: 2, dueDate: '2026-05-15' }),
    ],
    ...overrides,
  }) as LoanDto;

const buildStatement = (
  overrides: Partial<CreditCardStatementSummaryDto> = {},
): CreditCardStatementSummaryDto => ({
  id: 'st-1',
  period: '2026-05',
  label: 'Mayo 2026',
  closingDate: '2026-05-20',
  dueDate: '2026-06-05',
  nextClosingDate: '2026-06-20',
  nextDueDate: '2026-07-05',
  minimumPayment: 150000,
  closedAt: null,
  closedByCatchup: false,
  needsReview: false,
  lastClosedTotal: null,
  derivedStatus: 'OPEN',
  previousClosingBalance: 0,
  paymentsRealized: 0,
  financedBalance: 0,
  purchasesAndInstallmentsGross: 1500000,
  refundsAndCredits: 0,
  netPurchasesAndInstallments: 1500000,
  financialCharges: 0,
  balanceAdjustment: 0,
  totalStatement: 1500000,
  futureInstallments: 0,
  totalDebt: 3000000,
  forecastPayable: 1500000,
  unpostedInstallmentInterest: 0,
  deferredMovedOutAmount: 0,
  closingCharges: [],
  closingChargesTransactionId: null,
  balanceAdjustmentTransactionId: null,
  balanceAdjustmentMeta: null,
  movementsCount: 1,
  ...overrides,
});

const buildNextDue = (
  overrides: Partial<CreditCardNextPaymentDueDto> = {},
): CreditCardNextPaymentDueDto => ({
  period: '2026-05',
  label: 'Mayo 2026',
  closingDate: '2026-05-20',
  dueDate: '2026-06-05',
  amount: 1500000,
  amountBase: 1500000,
  statementTotal: 1500000,
  paidAmount: 0,
  minimumPayment: 150000,
  derivedStatus: 'OPEN',
  isOverdue: false,
  ...overrides,
});

const buildCard = (overrides: Partial<CreditCardListItemDto> = {}): CreditCardListItemDto => ({
  id: 'cc-1',
  name: 'Visa Oro',
  liabilityAccountId: 'acc-5',
  liabilityAccountName: 'Tarjeta',
  currencyId: 'cur-1',
  currencyCode: 'PYG',
  currencySymbol: '₲',
  decimalPlaces: 0,
  rateToBase: 1,
  defaultClosingDay: 20,
  defaultDueDay: 5,
  creditLimit: 10000000,
  openingDate: '2026-01-01',
  openingTransactionId: null,
  availableCredit: 7000000,
  availableCreditBase: 7000000,
  totalDebt: 3000000,
  totalDebtBase: 3000000,
  utilizationPct: 30,
  pendingCloseCount: 0,
  pendingClosePeriods: [],
  needsReviewCount: 0,
  futureInstallments: 0,
  futureInstallmentsBase: 0,
  activeInstallmentPlansCount: 0,
  canArchive: true,
  archiveBlockReason: null,
  canDelete: true,
  deleteBlockReason: null,
  activePeriod: '2026-05',
  createdAt: '2026-01-01T00:00:00Z',
  status: 'ACTIVE',
  activeStatement: buildStatement(),
  nextPaymentDue: buildNextDue(),
  ...overrides,
});

describe('NewTransactionPage branch coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchParams = new URLSearchParams();
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });
    (api.accounts.list as jest.Mock).mockResolvedValue(sampleAccounts);
    (api.currencies.list as jest.Mock).mockResolvedValue(sampleCurrencies);
    (api.creditCards.list as jest.Mock).mockResolvedValue({ cards: [buildCard()] });
  });

  test('resolves URL params for INCOME, accountId, installments and non-base currency fallback', async () => {
    mockSearchParams = new URLSearchParams('type=INCOME&accountId=acc-3&installments=true');
    (api.currencies.list as jest.Mock).mockResolvedValue([]);
    (api.creditCards.list as jest.Mock).mockRejectedValue(new Error('cc fail'));

    render(<NewTransactionPage />);

    const form = await screen.findByTestId('quick-form');
    expect(form).toHaveAttribute('data-op', 'INCOME');
    expect(form).toHaveAttribute('data-primary', 'acc-3');
    expect(form).toHaveAttribute('data-installment', 'true');
  });

  test('resolves URL param type=TRANSFER and handles summary fallback', async () => {
    mockSearchParams = new URLSearchParams('type=TRANSFER');
    (api.accounts.summary as jest.Mock).mockRejectedValue(new Error('no summary'));

    render(<NewTransactionPage />);

    const form = await screen.findByTestId('quick-form');
    expect(form).toHaveAttribute('data-op', 'TRANSFER');
    expect(api.accounts.list).toHaveBeenCalledWith('ACTIVE');
  });

  test('shows error banner when initial data fetch fails', async () => {
    (api.currencies.list as jest.Mock).mockRejectedValue(new Error('boom'));

    render(<NewTransactionPage />);

    expect(
      await screen.findByText('Error al cargar cuentas y monedas de respaldo.'),
    ).toBeInTheDocument();
  });

  test.each([
    ['COMMITMENT', 'c-1', 'Pagos y Cobros', '/commitments/c-1'],
    ['COMMITMENT', null, 'Pagos y Cobros', '/commitments'],
    ['LOAN', 'l-1', 'Préstamos', '/loans/l-1'],
    ['LOAN', null, 'Préstamos', '/loans'],
    ['CREDIT_CARD', 'cc-9', 'Tarjetas de Crédito', '/credit-cards/cc-9'],
    ['CREDIT_CARD', null, 'Tarjetas de Crédito', '/credit-cards'],
    ['UNKNOWN_MOD', null, 'Módulo Vinculado', '/commitments'],
  ])(
    'blocks edit for controlled origin %s (entity=%s)',
    async (originModule, originEntityId, label, href) => {
      mockSearchParams = new URLSearchParams('edit=tx-ctrl');
      (api.transactions.get as jest.Mock).mockResolvedValue({
        id: 'tx-ctrl',
        originModule,
        originEntityId,
      });

      render(<NewTransactionPage />);

      const link = await screen.findByRole('link', { name: new RegExp(`Ir a ${label}`, 'i') });
      expect(link).toHaveAttribute('href', href);
      expect(screen.getByText(/no puede editarse manualmente/i)).toBeInTheDocument();
    },
  );

  test('allows editing legacy BALANCE_ADJUSTMENT transaction from the ledger', async () => {
    mockSearchParams = new URLSearchParams('edit=tx-adj');
    (api.transactions.get as jest.Mock).mockResolvedValue({
      id: 'tx-adj',
      originModule: 'BALANCE_ADJUSTMENT',
      originEntityId: 'cc-1',
      accountingDate: '2026-05-10',
      description: 'Ajuste legacy',
      entries: [
        { accountId: 'acc-1', entryType: 'DEBIT', amount: 100 },
        { accountId: 'acc-2', entryType: 'CREDIT', amount: 100 },
      ],
    });

    render(<NewTransactionPage />);

    expect(await screen.findByTestId('free-journal-form')).toBeInTheDocument();
    expect(screen.queryByText(/no puede editarse manualmente/i)).not.toBeInTheDocument();
  });

  test('blocks clone for controlled origin and handles transaction get error', async () => {
    mockSearchParams = new URLSearchParams('cloneFrom=tx-ctrl');
    (api.transactions.get as jest.Mock).mockResolvedValue({
      id: 'tx-ctrl',
      originModule: 'LOAN',
      originEntityId: 'l-5',
    });

    const { unmount } = render(<NewTransactionPage />);
    expect(await screen.findByText(/no puede duplicarse manualmente/i)).toBeInTheDocument();
    unmount();

    mockSearchParams = new URLSearchParams('edit=tx-missing');
    (api.transactions.get as jest.Mock).mockRejectedValue(new Error('not found'));

    render(<NewTransactionPage />);
    expect(
      await screen.findByText('Error al recuperar los datos del asiento contable.'),
    ).toBeInTheDocument();
  });

  test('maps edit transactions for INCOME, TRANSFER, unmappable 2-entry and multi-entry fallback', async () => {
    // INCOME mapping with Date object fallback
    mockSearchParams = new URLSearchParams('edit=tx-inc');
    (api.transactions.get as jest.Mock).mockResolvedValue({
      id: 'tx-inc',
      date: new Date('2026-04-10T12:00:00Z'),
      description: '',
      entries: [
        { accountId: 'acc-1', entryType: 'DEBIT', amount: 500 },
        { accountId: 'acc-4', entryType: 'CREDIT', amount: 500 },
      ],
    });
    const { unmount: u1 } = render(<NewTransactionPage />);
    const incForm = await screen.findByTestId('quick-form');
    expect(incForm).toHaveAttribute('data-op', 'INCOME');
    u1();

    // TRANSFER mapping with invalid date fallback
    mockSearchParams = new URLSearchParams('edit=tx-tr');
    (api.transactions.get as jest.Mock).mockResolvedValue({
      id: 'tx-tr',
      accountingDate: 'not-a-date',
      description: 'Traspaso',
      entries: [
        { accountId: 'acc-3', entryType: 'DEBIT', amount: 200 },
        { accountId: 'acc-1', entryType: 'CREDIT', amount: 200 },
      ],
    });
    const { unmount: u2 } = render(<NewTransactionPage />);
    const trForm = await screen.findByTestId('quick-form');
    expect(trForm).toHaveAttribute('data-op', 'TRANSFER');
    u2();

    // Unmappable 2-entry falls back to FreeJournalEntryGrid
    mockSearchParams = new URLSearchParams('edit=tx-free');
    (api.transactions.get as jest.Mock).mockResolvedValue({
      id: 'tx-free',
      accountingDate: '2026-04-11',
      description: 'Ajuste',
      entries: [
        { accountId: 'acc-5', entryType: 'DEBIT', amount: 100 },
        { accountId: 'acc-5', entryType: 'CREDIT', amount: 100 },
      ],
    });
    const { unmount: u3 } = render(<NewTransactionPage />);
    expect(await screen.findByTestId('free-journal-form')).toBeInTheDocument();
    u3();

    // 3-entry also goes to FreeJournalEntryGrid
    mockSearchParams = new URLSearchParams('edit=tx-3');
    (api.transactions.get as jest.Mock).mockResolvedValue({
      id: 'tx-3',
      accountingDate: '2026-04-12',
      entries: [
        { id: 'e1', accountId: 'acc-2', entryType: 'DEBIT', amount: 50 },
        { id: 'e2', accountId: 'acc-2', entryType: 'DEBIT', amount: 50 },
        { id: 'e3', accountId: 'acc-1', entryType: 'CREDIT', amount: 100 },
      ],
    });
    render(<NewTransactionPage />);
    expect(await screen.findByTestId('free-journal-form')).toBeInTheDocument();
  });

  test('handles submit error messages, success redirect with returnTo and installment plan submit', async () => {
    jest.useFakeTimers();
    mockSearchParams = new URLSearchParams('returnTo=/custom-dest');

    render(<NewTransactionPage />);
    await screen.findByTestId('quick-form');

    // Period errors
    (api.transactions.create as jest.Mock).mockRejectedValueOnce(
      new Error('No accounting period found for date'),
    );
    fireEvent.click(screen.getByText('MockQuickSubmit'));
    expect(
      await screen.findByText(/No existe un período contable configurado/i),
    ).toBeInTheDocument();

    (api.transactions.create as jest.Mock).mockRejectedValueOnce(
      new Error('The accounting period for the transaction date is closed'),
    );
    fireEvent.click(screen.getByText('MockQuickSubmit'));
    expect(await screen.findByText(/se encuentra cerrado/i)).toBeInTheDocument();

    (api.transactions.create as jest.Mock).mockRejectedValueOnce(
      new Error('The accounting period for the transaction date is in planning status'),
    );
    fireEvent.click(screen.getByText('MockQuickSubmit'));
    expect(await screen.findByText(/estado de planificación/i)).toBeInTheDocument();

    (api.transactions.create as jest.Mock).mockRejectedValueOnce(new Error('Fallo genérico'));
    fireEvent.click(screen.getByText('MockQuickSubmit'));
    expect(await screen.findByText('Fallo genérico')).toBeInTheDocument();

    // Installment plan error + success
    (api.creditCards.createInstallmentPlan as jest.Mock).mockRejectedValueOnce(
      new Error('Plan inválido'),
    );
    fireEvent.click(screen.getByText('MockInstallmentSubmit'));
    expect(await screen.findByText('Plan inválido')).toBeInTheDocument();

    (api.creditCards.createInstallmentPlan as jest.Mock).mockResolvedValueOnce({});
    fireEvent.click(screen.getByText('MockInstallmentSubmit'));
    expect(
      await screen.findByText('Compra en cuotas registrada exitosamente.'),
    ).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(900);
    });
    expect(mockPush).toHaveBeenCalledWith('/custom-dest');

    // Transaction create success + redirect
    (api.transactions.create as jest.Mock).mockResolvedValueOnce({});
    fireEvent.click(screen.getByText('MockQuickSubmit'));
    expect(
      await screen.findByText('Asiento contable registrado exitosamente.'),
    ).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(1100);
    });
    expect(mockPush).toHaveBeenCalledTimes(2);
    jest.useRealTimers();
  });

  test('handles installment plan default redirect when returnTo is absent', async () => {
    jest.useFakeTimers();
    (api.creditCards.createInstallmentPlan as jest.Mock).mockResolvedValueOnce({});

    render(<NewTransactionPage />);
    await screen.findByTestId('quick-form');

    fireEvent.click(screen.getByText('MockInstallmentSubmit'));
    expect(
      await screen.findByText('Compra en cuotas registrada exitosamente.'),
    ).toBeInTheDocument();
    act(() => {
      jest.advanceTimersByTime(900);
    });
    expect(mockPush).toHaveBeenCalledWith('/credit-cards/cc-1');
    jest.useRealTimers();
  });

  test('handles quick create account callbacks, cancel confirmation and beforeunload', async () => {
    render(<NewTransactionPage />);
    await screen.findByTestId('quick-form');

    // Clean cancel navigates immediately
    fireEvent.click(screen.getByText('MockQuickCancel'));
    expect(mockPush).toHaveBeenCalledWith('/transactions');

    // Same mode click is noop
    fireEvent.click(screen.getByText('MockTabQuick'));

    // Quick create primary account -> save new account (marks dirty)
    fireEvent.click(screen.getByText('MockQuickCreatePrimary'));
    expect(screen.getByTestId('account-modal')).toHaveAttribute('data-scope', 'ACCOUNTS');
    fireEvent.click(screen.getByText('MockAccountModalSaveNew'));
    expect(screen.getByTestId('quick-form')).toHaveAttribute('data-primary', 'new-acc-99');

    // Quick create secondary account -> save existing account (CATEGORIES scope)
    fireEvent.click(screen.getByText('MockQuickCreateSecondary'));
    expect(screen.getByTestId('account-modal')).toHaveAttribute('data-scope', 'CATEGORIES');
    fireEvent.click(screen.getByText('MockAccountModalSaveExisting'));
    expect(screen.getByTestId('quick-form')).toHaveAttribute('data-secondary', 'acc-1');

    // Dirty beforeunload handler
    const evt = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(evt);
    expect(evt.defaultPrevented).toBe(true);

    // Dirty cancel opens confirm dialog -> stay editing -> then leave
    fireEvent.click(screen.getByText('MockQuickCancel'));
    expect(screen.getByText('¿Descartar Cambios?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Seguir Editando' }));
    expect(screen.queryByText('¿Descartar Cambios?')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('MockQuickCancel'));
    fireEvent.click(screen.getByRole('button', { name: 'Salir de Todos Modos' }));
    expect(mockPush).toHaveBeenCalledWith('/transactions');

    // Switch to FreeJournal (now clean) and quick create on line index 1
    fireEvent.click(screen.getByText('MockTabFree'));
    const freeForm = await screen.findByTestId('free-journal-form');
    fireEvent.click(screen.getByText('MockFreeCreateLine1'));
    fireEvent.click(screen.getByText('MockAccountModalSaveNew'));
    expect(freeForm).toHaveAttribute('data-line1', 'new-acc-99');
  });
});

describe('BalanceSheetPage branch coverage', () => {
  const samplePeriods = [
    { id: 'p-1', name: '2026-04', status: 'OPEN' },
    { id: 'p-2', name: '2026-05', status: 'OPEN' },
    { id: 'p-3', name: '2026-03', status: 'CLOSED' },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    (api.periods.list as jest.Mock).mockResolvedValue(samplePeriods);
    (api.currencies.list as jest.Mock).mockResolvedValue(sampleCurrencies);
  });

  test('renders empty state when no periods exist', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue([]);
    render(<BalanceSheetPage />);

    expect(await screen.findByText('No hay períodos contables registrados')).toBeInTheDocument();
  });

  test('shows error when loading periods fails', async () => {
    (api.periods.list as jest.Mock).mockRejectedValue(new Error('periods error'));
    render(<BalanceSheetPage />);

    expect(await screen.findByText('periods error')).toBeInTheDocument();
  });

  test('renders unbalanced period report, empty sections, breakdown with Sin fecha and print', async () => {
    const printMock = jest.fn();
    Object.defineProperty(window, 'print', {
      value: printMock,
      configurable: true,
      writable: true,
    });
    (api.currencies.list as jest.Mock).mockResolvedValue([]);
    (api.reports.balanceSheet as jest.Mock).mockResolvedValue({
      mode: 'period',
      period: '2026-05',
      assets: [
        {
          accountId: 'ar-1',
          name: 'Cuentas por Cobrar',
          balance: 2000,
          contactBreakdown: [
            { contactId: 'c1', contactName: 'Ana', amount: 1200, hasNoDate: true },
            { contactId: null, contactName: 'Luis', amount: 800, hasNoDate: false },
          ],
        },
      ],
      liabilities: [],
      equity: [],
      totalAssets: 2000,
      totalLiabilities: 0,
      totalEquity: 1000,
      balanced: false,
    });

    render(<BalanceSheetPage />);

    expect(await screen.findByText(/El balance no se encuentra equilibrado/i)).toBeInTheDocument();
    expect(screen.getByText('No hay cuentas de Pasivos con movimientos.')).toBeInTheDocument();
    expect(screen.getByText('Descuadrado')).toBeInTheDocument();

    // Expand and collapse contact breakdown
    const expandBtn = screen.getByRole('button', { name: /Expandir Cuentas por Cobrar/i });
    fireEvent.click(expandBtn);
    expect(screen.getByText('Sin fecha')).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    expect(screen.getByText(/Luis/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Colapsar Cuentas por Cobrar/i }));
    expect(screen.queryByText('Sin fecha')).not.toBeInTheDocument();

    // Print
    fireEvent.click(screen.getByRole('button', { name: /Imprimir/i }));
    expect(printMock).toHaveBeenCalled();

    // Change period triggers reload; make it fail
    (api.reports.balanceSheet as jest.Mock).mockRejectedValueOnce(new Error('report fail'));
    const select = screen.getByRole('combobox');
    fireEvent.change(select, { target: { value: 'p-3' } });
    expect(await screen.findByText('report fail')).toBeInTheDocument();
  });

  test('switches to date mode and comparative mode (add, change, remove periods)', async () => {
    (api.reports.balanceSheet as jest.Mock).mockImplementation(
      (opts: { mode: string; periodIds?: string[] }) => {
        if (opts.mode === 'date') {
          return Promise.resolve({
            mode: 'date',
            date: '2026-05-10',
            assets: [],
            liabilities: [{ accountId: 'l-1', name: 'Préstamo', balance: 500 }],
            equity: [],
            totalAssets: 0,
            totalLiabilities: 500,
            totalEquity: -500,
            balanced: true,
          });
        }
        if (opts.mode === 'comparative') {
          const count = opts.periodIds?.length || 2;
          const arr = Array.from({ length: count }, (_, i) => (i + 1) * 100);
          return Promise.resolve({
            mode: 'comparative',
            periods: (opts.periodIds || ['p-1', 'p-2']).map((_, i) => `2026-0${i + 3}`),
            assets: [{ accountId: 'a-1', name: 'Caja', balances: arr }],
            liabilities: [{ accountId: 'l-1', name: 'Deuda', balances: arr }],
            equity: [{ accountId: 'e-1', name: 'Capital', balances: arr }],
            totalAssets: arr,
            totalLiabilities: arr,
            totalEquity: arr.map(() => 0),
            balanced: arr.map((_, i) => i === 0),
          });
        }
        return Promise.resolve({
          mode: 'period',
          period: '2026-05',
          assets: [],
          liabilities: [],
          equity: [],
          totalAssets: 0,
          totalLiabilities: 0,
          totalEquity: 0,
          balanced: true,
        });
      },
    );

    render(<BalanceSheetPage />);
    await screen.findByText('No hay cuentas de Activos con movimientos.');

    // Switch to date mode
    fireEvent.click(screen.getByRole('button', { name: /A la Fecha/i }));
    const dateInput = await screen.findByDisplayValue(/\d{4}-\d{2}-\d{2}/);
    fireEvent.change(dateInput, { target: { value: '2026-05-10' } });
    expect(await screen.findByText(/A la fecha: 2026-05-10/i)).toBeInTheDocument();

    // Switch to comparative mode
    fireEvent.click(screen.getByRole('button', { name: /Comparativo/i }));
    expect(await screen.findByText(/Comparativa de Períodos/i)).toBeInTheDocument();
    expect(screen.getByText('Cuadrado')).toBeInTheDocument();
    expect(screen.getByText('Descuadrado')).toBeInTheDocument();

    // Add 3rd period, change select, then remove one
    fireEvent.click(screen.getByRole('button', { name: /Añadir/i }));
    const selects = screen.getAllByRole('combobox');
    expect(selects).toHaveLength(3);
    fireEvent.change(selects[2], { target: { value: 'p-1' } });

    // Remove buttons appear when > 2 periods selected
    const allButtons = screen.getAllByRole('button');
    const removeBtn = allButtons.find((b) => b.className.includes('text-red-500'));
    expect(removeBtn).toBeDefined();
    fireEvent.click(removeBtn!);
    await waitFor(() => {
      expect(screen.getAllByRole('combobox')).toHaveLength(2);
    });
  });
});

describe('LoansPage branch coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });
    (api.currencies.list as jest.Mock).mockResolvedValue(sampleCurrencies);
  });

  test('renders error state with retry and empty state', async () => {
    (api.loans.list as jest.Mock).mockRejectedValueOnce(new Error('Error red préstamos'));
    render(<LoansPage />);

    expect(await screen.findByText('Error red préstamos')).toBeInTheDocument();

    (api.loans.list as jest.Mock).mockResolvedValueOnce({ loans: [], kpis: undefined });
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Todavía no tenés préstamos cargados')).toBeInTheDocument();
    expect(screen.getByText('Sin vencimientos')).toBeInTheDocument();
    expect(screen.getByText('Todo al día')).toBeInTheDocument();
  });

  test('covers filters, search, empty filter reset, BY_LOAN expand/pay/toast and AGENDA view', async () => {
    const activeLoan = buildLoan({
      installments: [
        buildInstallment({
          id: 'inst-1',
          installmentNumber: 1,
          dueDate: '2026-05-15',
          status: 'PARTIAL',
          isOverdue: true,
        }),
        buildInstallment({
          id: 'inst-2',
          installmentNumber: 2,
          dueDate: '2026-05-15',
          status: 'PENDING',
        }),
      ],
    });
    const settledLoan = buildLoan({
      id: 'loan-2',
      name: 'Préstamo Saldado',
      status: 'SETTLED',
      annualRate: 0,
      defaultPaymentAccountName: undefined,
      pendingPrincipal: 0,
      progressPercent: 100,
      pendingInstallmentsCount: 0,
      installments: [
        buildInstallment({ id: 'inst-s1', installmentNumber: 1, status: 'PAID', pendingTotal: 0 }),
      ],
    });

    (api.loans.list as jest.Mock).mockResolvedValue({
      loans: [activeLoan, settledLoan],
      kpis: {
        totalPendingPrincipalBase: 7000000,
        monthlyLoadBase: 550000,
        activeLoansCount: 1,
        settledLoansCount: 1,
        pendingInstallmentsCount: 2,
        paidInstallmentsCount: 2,
        nextInstallment: {
          loanId: 'loan-1',
          loanName: 'Préstamo Vehicular',
          installmentNumber: 1,
          dueDate: '2026-05-15',
          pendingTotal: 550000,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
          isOverdue: true,
        },
      },
    });

    render(<LoansPage />);

    expect(await screen.findByText('Préstamo Vehicular')).toBeInTheDocument();
    expect(screen.getByText(/Vencida ·/)).toBeInTheDocument();
    expect(screen.getByText(/1 saldado\(s\)/)).toBeInTheDocument();

    // Collapse first active loan
    fireEvent.click(screen.getByRole('button', { name: /Ocultar cuotas/i }));
    expect(screen.getAllByRole('button', { name: /Próximas cuotas/i })).toHaveLength(2);

    // Expand settled loan shows all paid message
    const expandBtns = screen.getAllByRole('button', { name: /Próximas cuotas/i });
    fireEvent.click(expandBtns[1]);
    expect(
      screen.getByText('Todas las cuotas de este préstamo están saldadas.'),
    ).toBeInTheDocument();

    // Pay partial installment opens modal -> confirm -> toast -> dismiss
    fireEvent.click(screen.getByRole('button', { name: 'Pagar resto #1' }));
    expect(screen.getByTestId('pay-loan-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByText('MockConfirmLoanPayment'));
    expect(await screen.findByTestId('loan-toast')).toBeInTheDocument();
    fireEvent.click(screen.getByText('MockDismissToast'));
    expect(screen.queryByTestId('loan-toast')).not.toBeInTheDocument();

    // Switch to AGENDA view
    fireEvent.click(screen.getByRole('button', { name: 'Agenda de Cuotas' }));
    expect(screen.getByRole('button', { name: 'Pagar resto' })).toBeInTheDocument();
    expect(screen.getByText('En espera')).toBeInTheDocument();

    // Filter to SETTLED shows empty agenda
    fireEvent.click(screen.getByRole('button', { name: /Saldados \(1\)/i }));
    expect(
      screen.getByText('No hay cuotas pendientes en los préstamos filtrados.'),
    ).toBeInTheDocument();

    // Search with no matches -> Limpiar filtros
    const search = screen.getByRole('searchbox', { name: 'Buscar préstamo' });
    fireEvent.change(search, { target: { value: 'zzzz' } });
    expect(
      screen.getByText('No hay préstamos que coincidan con el filtro aplicado.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar filtros' }));
    expect(screen.getAllByText('Préstamo Vehicular').length).toBeGreaterThan(0);
  });
});

describe('CreditCardsPage branch coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });
    (api.currencies.list as jest.Mock).mockResolvedValue(sampleCurrencies);
  });

  test('renders error state and empty state with new card modal', async () => {
    (api.creditCards.list as jest.Mock).mockRejectedValueOnce(new Error('cc load error'));
    const { unmount } = render(<CreditCardsPage />);
    expect(await screen.findByText('cc load error')).toBeInTheDocument();
    unmount();

    (api.currencies.list as jest.Mock).mockResolvedValue([]);
    (api.creditCards.list as jest.Mock).mockResolvedValue({
      cards: [],
      archivedCards: [],
      kpis: {
        totalDebtBase: 0,
        totalAvailableCreditBase: null,
        totalCreditLimitBase: null,
        utilizationPct: null,
        activeCardsCount: 0,
        archivedCardsCount: 0,
        totalPendingCloseCount: 0,
        nextDue: null,
      },
    });
    render(<CreditCardsPage />);
    expect(await screen.findByText('Registra tu primera tarjeta de crédito')).toBeInTheDocument();
    expect(screen.getByText('Sin límite')).toBeInTheDocument();
    expect(screen.getByText('Al día')).toBeInTheDocument();

    // Open NewCreditCardModal from empty state CTA
    const newButtons = screen.getAllByRole('button', { name: 'Nueva tarjeta' });
    fireEvent.click(newButtons[1]);
    expect(screen.getByTestId('new-cc-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByText('MockCreateCardSuccess'));
    fireEvent.click(screen.getByText('MockCloseNewCardModal'));
  });

  test('covers card variants, keyboard nav, payment modal and archived reactivation', async () => {
    const cardHighUtil = buildCard({
      id: 'cc-1',
      name: 'Visa Platino',
      utilizationPct: 90,
      creditLimit: 5000000,
      availableCredit: 500000,
      totalDebt: 4500000,
      pendingCloseCount: 2,
      activeStatement: buildStatement({
        totalStatement: 4500000,
        derivedStatus: 'PENDING_CLOSE',
      }),
      nextPaymentDue: buildNextDue({
        period: '2026-04',
        dueDate: '2026-05-05',
        amount: 2000000,
      }),
    });
    const cardCredit = buildCard({
      id: 'cc-2',
      name: 'Master Black',
      totalDebt: -50000,
      availableCredit: null,
      creditLimit: null,
      utilizationPct: null,
      nextPaymentDue: null,
    });
    const cardUndefDue = buildCard({
      id: 'cc-3',
      name: 'Amex Azul',
      utilizationPct: 40,
      nextPaymentDue: undefined,
    });
    const archivedCard = buildCard({ id: 'cc-arch', name: 'Visa Vieja', status: 'INACTIVE' });

    (api.creditCards.list as jest.Mock).mockResolvedValue({
      cards: [cardHighUtil, cardCredit, cardUndefDue],
      archivedCards: [archivedCard],
      kpis: {
        totalDebtBase: 4500000,
        totalAvailableCreditBase: 500000,
        totalCreditLimitBase: 5000000,
        utilizationPct: 90,
        activeCardsCount: 3,
        archivedCardsCount: 1,
        totalPendingCloseCount: 2,
        nextDue: {
          creditCardId: 'cc-1',
          creditCardName: 'Visa Platino',
          amount: 2000000,
          dueDate: '2026-05-05',
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
        },
      },
    });

    render(<CreditCardsPage />);

    expect(await screen.findByText('Visa Platino')).toBeInTheDocument();
    expect(screen.getByText('2 extractos por cerrar')).toBeInTheDocument();
    expect(screen.getByText('2 por cerrar')).toBeInTheDocument();
    expect(screen.getByText('Saldo a favor')).toBeInTheDocument();
    expect(screen.getByText(/Al día · Próximo cierre/)).toBeInTheDocument();

    // Card click and keyboard navigation
    const masterHeading = screen.getByText('Master Black');
    const masterCard = masterHeading.closest('[role="button"]')!;
    fireEvent.click(masterCard);
    expect(mockPush).toHaveBeenCalledWith('/credit-cards/cc-2');

    fireEvent.keyDown(masterCard, { key: 'Enter' });
    expect(mockPush).toHaveBeenCalledTimes(2);

    // Open payment modal from card action (stops propagation)
    const payButtons = screen.getAllByRole('button', { name: 'Pagar' });
    fireEvent.click(payButtons[0]);
    expect(screen.getByTestId('pay-cc-modal')).toHaveAttribute('data-card', 'Visa Platino');
    fireEvent.click(screen.getByText('MockConfirmCardPayment'));
    fireEvent.click(screen.getByText('MockClosePayCardModal'));

    // Expand archived cards and test reactivate failure + success
    fireEvent.click(screen.getByRole('button', { name: /Tarjetas archivadas \(1\)/i }));
    expect(screen.getByText('Visa Vieja')).toBeInTheDocument();

    (api.creditCards.reactivate as jest.Mock).mockRejectedValueOnce(new Error('reactivate fail'));
    fireEvent.click(screen.getByRole('button', { name: /Reactivar/i }));
    expect(await screen.findByText('reactivate fail')).toBeInTheDocument();

    (api.creditCards.reactivate as jest.Mock).mockResolvedValueOnce({});
    fireEvent.click(screen.getByRole('button', { name: /Reactivar/i }));
    await waitFor(() => {
      expect(api.creditCards.reactivate).toHaveBeenCalledTimes(2);
    });
  });
});
