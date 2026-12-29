import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  AccountType,
  CreditCardDetailResponse,
  CreditCardInstallmentPlanStatus,
  CreditCardListItemDto,
  CreditCardMovementKind,
  CreditCardStatementDerivedStatus,
  CreditCardStatementSummaryDto,
} from '@sistema-contable/shared';
import {
  formatCardDateDayMonth,
  formatCardDateShort,
  getInstallmentPlanStatusBadgeMeta,
  getMovementKindBadgeMeta,
  getStatementPrimaryCtaLabel,
  getStatementStatusBadgeMeta,
  getTodayLocalIso,
  matchesMovementFilter,
  type MovementFilterTab,
} from '../components/credit-cards/credit-card-ui';
import { EditCreditCardModal } from '../components/credit-cards/EditCreditCardModal';
import {
  CreditCardOnboardingForm,
  createEmptyCreditCardOnboardingDraft,
  validateCreditCardOnboardingDraft,
  type CreditCardOnboardingDraft,
} from '../components/credit-cards/CreditCardOnboardingForm';
import { api } from '../services/api';
import type { AccountOption } from '../types/account';

jest.mock('../services/api', () => ({
  api: {
    creditCards: {
      update: jest.fn(),
      archive: jest.fn(),
      reactivate: jest.fn(),
      delete: jest.fn(),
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
      <span>QuickCreate:{initialName}</span>
      <button type="button" onClick={() => void onSuccess({ id: 'acc-created' })}>
        SaveQuickAccount
      </button>
      <button type="button" onClick={onClose}>
        CloseQuickAccount
      </button>
    </div>
  ),
}));

jest.mock('../components/transactions/AccountPickerSheet', () => ({
  __esModule: true,
  default: ({
    label,
    selectedAccountId,
    onSelect,
    onQuickCreateAccount,
    accounts,
  }: {
    label?: string;
    selectedAccountId: string;
    onSelect: (acc: AccountOption) => void;
    onQuickCreateAccount?: (name: string, type?: AccountType) => void;
    accounts: AccountOption[];
  }) => (
    <div>
      <span>{label}</span>
      <select
        aria-label={label || 'picker'}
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
      {onQuickCreateAccount && (
        <button type="button" onClick={() => onQuickCreateAccount('Cuenta Nueva')}>
          QuickCreateTrigger
        </button>
      )}
    </div>
  ),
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
  },
  {
    id: 'acc-exp',
    name: 'Comisiones',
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
    name: 'Reintegros',
    type: AccountType.INCOME,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
];

const openStatement: CreditCardStatementSummaryDto = {
  id: 'st-open',
  period: '2026-11',
  label: 'Noviembre 2026',
  closingDate: '2026-11-24',
  dueDate: '2026-12-10',
  nextClosingDate: null,
  nextDueDate: null,
  minimumPayment: null,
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
  futureInstallments: 300000,
  totalDebt: 800000,
  forecastPayable: 500000,
  unpostedInstallmentInterest: 15000,
  deferredMovedOutAmount: 0,
  closingCharges: [],
  closingChargesTransactionId: null,
  balanceAdjustmentTransactionId: null,
  balanceAdjustmentMeta: null,
  movementsCount: 1,
};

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
  activeStatement: openStatement,
  pendingCloseCount: 0,
  pendingClosePeriods: [],
  needsReviewCount: 0,
  totalDebt: 800000,
  totalDebtBase: 800000,
  availableCredit: 4200000,
  availableCreditBase: 4200000,
  utilizationPct: 16,
  futureInstallments: 300000,
  futureInstallmentsBase: 300000,
  activeInstallmentPlansCount: 1,
  canArchive: true,
  archiveBlockReason: null,
  canDelete: true,
  deleteBlockReason: null,
  createdAt: '2026-09-01T00:00:00Z',
};

const mockDetail: CreditCardDetailResponse = {
  card: baseCard,
  cycles: [openStatement],
  selectedCycle: { ...openStatement, movements: [] },
  installmentPlans: [],
};

describe('credit-card-ui helpers', () => {
  test('formats dates and falls back gracefully', () => {
    expect(formatCardDateShort(null)).toBe('—');
    expect(formatCardDateShort(undefined)).toBe('—');
    expect(formatCardDateShort('invalid')).toBe('invalid');
    expect(formatCardDateShort('2026-11-24T12:00:00Z')).toBe('24/11/2026');

    expect(formatCardDateDayMonth(null)).toBe('—');
    expect(formatCardDateDayMonth('not-a-date')).toBe('not-a-date');
    expect(formatCardDateDayMonth('2026-11-24')).toBe('24/11');
    expect(getTodayLocalIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test('returns metadata for all statement statuses and primary CTA labels', () => {
    const statuses: CreditCardStatementDerivedStatus[] = [
      'OPEN',
      'INACTIVE',
      'PENDING_CLOSE',
      'CLOSED',
      'CLOSED_BY_CATCHUP',
      'NEEDS_REVIEW',
    ];
    for (const s of statuses) {
      expect(getStatementStatusBadgeMeta(s).label).toBeTruthy();
    }

    expect(getStatementPrimaryCtaLabel('NEEDS_REVIEW', 0)).toBe('Revisar extracto');
    expect(getStatementPrimaryCtaLabel('CLOSED', 0)).toBe('Ajustar extracto');
    expect(getStatementPrimaryCtaLabel('CLOSED_BY_CATCHUP', 0)).toBe('Ajustar extracto');
    expect(getStatementPrimaryCtaLabel('PENDING_CLOSE', 2)).toBe('Cerrar último extracto');
    expect(getStatementPrimaryCtaLabel('PENDING_CLOSE', 1)).toBe('Cerrar extracto');
    expect(getStatementPrimaryCtaLabel('OPEN', 0)).toBe('Cerrar extracto');
  });

  test('returns metadata for all movement kinds, plan statuses, and matches filter tabs', () => {
    const kinds: CreditCardMovementKind[] = [
      'OPENING_BALANCE',
      'PURCHASE',
      'INSTALLMENT_PRINCIPAL',
      'INSTALLMENT_INTEREST',
      'PAYMENT',
      'REFUND',
      'PLAN_REFUND',
      'CLOSING_CHARGE',
      'PLAN_DECAY_FEE',
      'BALANCE_ADJUSTMENT',
      'PLAN_DECAY',
    ];
    for (const k of kinds) {
      expect(getMovementKindBadgeMeta(k).label).toBeTruthy();
    }

    const planStatuses: CreditCardInstallmentPlanStatus[] = ['ACTIVE', 'DECAYED', 'REFUNDED'];
    for (const ps of planStatuses) {
      expect(getInstallmentPlanStatusBadgeMeta(ps).label).toBeTruthy();
    }

    expect(matchesMovementFilter('PURCHASE', 'ALL')).toBe(true);
    expect(matchesMovementFilter('OPENING_BALANCE', 'PURCHASES')).toBe(true);
    expect(matchesMovementFilter('PAYMENT', 'PURCHASES')).toBe(false);
    expect(matchesMovementFilter('INSTALLMENT_PRINCIPAL', 'INSTALLMENTS')).toBe(true);
    expect(matchesMovementFilter('INSTALLMENT_INTEREST', 'INSTALLMENTS')).toBe(true);
    expect(matchesMovementFilter('PLAN_DECAY', 'INSTALLMENTS')).toBe(true);
    expect(matchesMovementFilter('PAYMENT', 'PAYMENTS')).toBe(true);
    expect(matchesMovementFilter('REFUND', 'REFUNDS')).toBe(true);
    expect(matchesMovementFilter('PLAN_REFUND', 'REFUNDS')).toBe(true);
    expect(matchesMovementFilter('CLOSING_CHARGE', 'CHARGES')).toBe(true);
    expect(matchesMovementFilter('PLAN_DECAY_FEE', 'CHARGES')).toBe(true);
    expect(matchesMovementFilter('BALANCE_ADJUSTMENT', 'CHARGES')).toBe(true);
    expect(matchesMovementFilter('PURCHASE', 'UNKNOWN' as MovementFilterTab)).toBe(true);
  });
});

describe('EditCreditCardModal Coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.creditCards.update as jest.Mock).mockResolvedValue(mockDetail);
    (api.creditCards.archive as jest.Mock).mockResolvedValue(mockDetail);
    (api.creditCards.reactivate as jest.Mock).mockResolvedValue(mockDetail);
    (api.creditCards.delete as jest.Mock).mockResolvedValue(undefined);
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });
  });

  test('returns null when closed and supports overlay/Escape closing', () => {
    const onClose = jest.fn();
    const { rerender } = render(
      <EditCreditCardModal
        isOpen={false}
        onClose={onClose}
        card={baseCard}
        accounts={sampleAccounts}
        onUpdated={jest.fn()}
        onDeleted={jest.fn()}
      />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <EditCreditCardModal
        isOpen={true}
        onClose={onClose}
        card={baseCard}
        openCycle={openStatement}
        accounts={sampleAccounts}
        initialFocus="dates"
        onUpdated={jest.fn()}
        onDeleted={jest.fn()}
      />,
    );
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('handles open cycle date validation, balance delta panels, quick-create, and submit', async () => {
    jest.useFakeTimers();
    const onUpdated = jest.fn();
    const onClose = jest.fn();
    const onAccountsChanged = jest.fn();

    render(
      <EditCreditCardModal
        isOpen={true}
        onClose={onClose}
        card={baseCard}
        openCycle={openStatement}
        accounts={sampleAccounts}
        initialFocus="balance"
        onUpdated={onUpdated}
        onDeleted={jest.fn()}
        onAccountsChanged={onAccountsChanged}
      />,
    );
    jest.runAllTimers();
    jest.useRealTimers();

    // Unposted interest hint
    expect(screen.getByText(/intereses estimados del próximo cierre/i)).toBeInTheDocument();

    // Due date earlier than closing date validation
    fireEvent.change(screen.getByLabelText('Próximo cierre'), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText('Próximo vencimiento'), {
      target: { value: '2026-12-10' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/anterior al cierre/i);

    // Fix dates
    fireEvent.change(screen.getByLabelText('Próximo vencimiento'), {
      target: { value: '2026-12-25' },
    });

    // Decrease debt below futureInstallments (300000) shows warning + delta panel
    fireEvent.change(screen.getByLabelText('Deuda total hoy'), { target: { value: '100000' } });
    expect(screen.getByTestId('balance-delta-panel')).toBeInTheDocument();
    expect(screen.getByText(/en cuotas futuras pendientes/i)).toBeInTheDocument();

    // Choose CATEGORY -> missing account validation
    fireEvent.click(screen.getByRole('radio', { name: /Descuento o devolución/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/cuenta o categoría/i);

    // Flip delta sign from decrease to increase clears selected category account
    fireEvent.change(screen.getByLabelText('Categoría de Ingreso'), {
      target: { value: 'acc-inc' },
    });
    fireEvent.change(screen.getByLabelText('Deuda total hoy'), { target: { value: '1000000' } });
    expect(screen.getByLabelText('Categoría de Gasto')).toHaveValue('');

    // Quick-create account flow (array response from summary)
    (api.accounts.summary as jest.Mock).mockResolvedValueOnce(sampleAccounts);
    fireEvent.click(screen.getByRole('button', { name: 'QuickCreateTrigger' }));
    expect(screen.getByTestId('mock-account-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'SaveQuickAccount' }));
    await waitFor(() => expect(onAccountsChanged).toHaveBeenCalled());

    // Switch to CASH_TRANSFER and test quick-create error swallow
    fireEvent.click(screen.getByRole('radio', { name: /Adelanto a mi cuenta/i }));
    (api.accounts.summary as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    fireEvent.click(screen.getByRole('button', { name: 'QuickCreateTrigger' }));
    fireEvent.click(screen.getByRole('button', { name: 'SaveQuickAccount' }));
    await waitFor(() => expect(screen.queryByTestId('mock-account-modal')).not.toBeInTheDocument());

    fireEvent.change(screen.getByLabelText('Nota (opcional)'), {
      target: { value: 'Ajuste manual' },
    });
    fireEvent.change(screen.getByLabelText('Línea de crédito (opcional)'), {
      target: { value: '' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(api.creditCards.update).toHaveBeenCalled());
    expect(onUpdated).toHaveBeenCalledWith(mockDetail);
    expect(onClose).toHaveBeenCalled();
  });

  test('handles non-open cycle day validation, archive/reactivate, delete flow, and API errors', async () => {
    const onDeleted = jest.fn();
    const { rerender } = render(
      <EditCreditCardModal
        isOpen={true}
        onClose={jest.fn()}
        card={{
          ...baseCard,
          creditLimit: null,
          canArchive: false,
          archiveBlockReason: 'Tiene deuda',
          activeStatement: { ...openStatement, unpostedInstallmentInterest: 0 },
        }}
        openCycle={null}
        accounts={sampleAccounts}
        onUpdated={jest.fn()}
        onDeleted={onDeleted}
      />,
    );

    expect(screen.getByText('Tiene deuda')).toBeInTheDocument();

    // Invalid closing day (bypass HTML max="31" validation to test JS guard)
    fireEvent.change(screen.getByLabelText('Día de cierre'), { target: { value: '40' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar cambios' }).closest('form')!);
    expect(screen.getByRole('alert')).toHaveTextContent(/entre 1 y 31/i);

    // Fix closing day and simulate API error on save
    fireEvent.change(screen.getByLabelText('Día de cierre'), { target: { value: '20' } });
    (api.creditCards.update as jest.Mock).mockRejectedValueOnce(new Error('Update failed'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Update failed'));

    // Empty name error (disable HTML required check by firing submit)
    fireEvent.change(screen.getByLabelText('Nombre de la tarjeta'), { target: { value: '   ' } });
    fireEvent.submit(screen.getByRole('button', { name: 'Guardar cambios' }).closest('form')!);
    expect(screen.getByRole('alert')).toHaveTextContent(/obligatorio/i);

    // Delete confirm -> cancel -> confirm -> error -> success
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar tarjeta' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Cancelar' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar tarjeta' }));
    (api.creditCards.delete as jest.Mock).mockRejectedValueOnce(new Error('No delete'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar eliminación' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('No delete'));

    (api.creditCards.delete as jest.Mock).mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar eliminación' }));
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());

    // Archive active card
    rerender(
      <EditCreditCardModal
        isOpen={true}
        onClose={jest.fn()}
        card={baseCard}
        openCycle={null}
        accounts={sampleAccounts}
        onUpdated={jest.fn()}
        onDeleted={onDeleted}
      />,
    );
    (api.creditCards.archive as jest.Mock).mockRejectedValueOnce(new Error('Archive fail'));
    fireEvent.click(screen.getByRole('button', { name: 'Archivar tarjeta' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Archive fail'));

    // Reactivate inactive card
    rerender(
      <EditCreditCardModal
        isOpen={true}
        onClose={jest.fn()}
        card={{ ...baseCard, status: 'INACTIVE' }}
        openCycle={null}
        accounts={sampleAccounts}
        onUpdated={jest.fn()}
        onDeleted={onDeleted}
      />,
    );
    expect(screen.getByText(/Reactivá la tarjeta para editar su saldo/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reactivar tarjeta' }));
    await waitFor(() => expect(api.creditCards.reactivate).toHaveBeenCalledWith('cc-1'));
  });
});

describe('CreditCardOnboardingForm Coverage', () => {
  test('createEmptyCreditCardOnboardingDraft and validateCreditCardOnboardingDraft cover all branches', () => {
    expect(createEmptyCreditCardOnboardingDraft()).toMatchObject({ name: '', currencyId: '' });
    expect(createEmptyCreditCardOnboardingDraft('usd', 'loc-1')).toMatchObject({
      localId: 'loc-1',
      currencyId: 'usd',
    });

    const base: CreditCardOnboardingDraft = {
      name: '',
      currencyId: 'pyg',
      creditLimit: '',
      totalDebtToday: '',
      nextClosingDate: '2026-10-20',
      nextDueDate: '2026-11-05',
      hasInstallments: false,
      preexistingInstallments: [],
    };

    expect(validateCreditCardOnboardingDraft(base, 0).error).toMatch(/obligatorio/i);
    expect(validateCreditCardOnboardingDraft(base, 0, 'Tarjeta 1').error).toMatch(/Tarjeta 1/i);

    expect(
      validateCreditCardOnboardingDraft({ ...base, name: 'Visa', creditLimit: '-1' }, 0).error,
    ).toMatch(/mayor a 0/i);

    expect(
      validateCreditCardOnboardingDraft({ ...base, name: 'Visa', totalDebtToday: '-10' }, 0).error,
    ).toMatch(/no puede ser negativa/i);

    expect(
      validateCreditCardOnboardingDraft({ ...base, name: 'Visa', nextClosingDate: '' }, 0).error,
    ).toMatch(/próximo cierre/i);

    expect(
      validateCreditCardOnboardingDraft({ ...base, name: 'Visa', nextDueDate: 'bad' }, 0).error,
    ).toMatch(/próximo vencimiento/i);

    expect(
      validateCreditCardOnboardingDraft(
        { ...base, name: 'Visa', nextClosingDate: '2026-01-01', nextDueDate: '2026-03-15' },
        0,
      ).error,
    ).toMatch(/45 días/i);

    expect(
      validateCreditCardOnboardingDraft(
        {
          ...base,
          name: 'Visa',
          totalDebtToday: '100',
          preexistingInstallments: [
            {
              description: 'TV',
              startInstallmentNumber: 1,
              installmentsCount: 3,
              withInterest: false,
              interestPerInstallment: 0,
              principalPerInstallment: 50,
              firstStatementPeriod: '2026-11',
            },
          ],
        },
        0,
      ).error,
    ).toMatch(/supera tu deuda total hoy/i);

    expect(
      validateCreditCardOnboardingDraft(
        {
          ...base,
          name: 'Visa',
          creditLimit: '5000',
          totalDebtToday: '1000',
        },
        2,
      ),
    ).toEqual({ error: null, creditLimit: 5000, totalDebtToday: 1000 });
  });

  test('renders currency select, schedule statuses, and preexisting installment wizard flow', () => {
    const Wrapper = ({
      initial,
      todayIso,
      decimals = 0,
    }: {
      initial: CreditCardOnboardingDraft;
      todayIso: string;
      decimals?: number;
    }) => {
      const [draft, setDraft] = React.useState(initial);
      return (
        <CreditCardOnboardingForm
          draft={draft}
          onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
          selectedCurrency={{
            code: decimals === 2 ? 'USD' : 'PYG',
            symbol: decimals === 2 ? '$' : '₲',
            decimalPlaces: decimals,
          }}
          showCurrencySelect={true}
          currencies={[
            { id: 'pyg', code: 'PYG', name: 'Guaraní', symbol: '₲', decimalPlaces: 0 },
            { id: 'usd', code: 'USD', name: 'Dólar', symbol: '$', decimalPlaces: 2 },
          ]}
          todayIso={todayIso}
        />
      );
    };

    // Zero debt status line + invalid date diff hides status
    const { rerender } = render(
      <Wrapper
        todayIso="2026-10-15"
        decimals={2}
        initial={{
          name: 'Visa USD',
          currencyId: 'usd',
          creditLimit: '5000',
          totalDebtToday: '0',
          nextClosingDate: '2026-10-25',
          nextDueDate: '2026-11-10',
          hasInstallments: false,
          preexistingInstallments: [],
        }}
      />,
    );
    expect(screen.getByTestId('cc-schedule-status')).toHaveTextContent(/Sin deuda/i);
    fireEvent.change(screen.getByLabelText('Moneda'), { target: { value: 'pyg' } });

    // > 45 days apart hides status line
    fireEvent.change(screen.getByLabelText('Próximo vencimiento'), {
      target: { value: '2027-02-01' },
    });
    expect(screen.queryByTestId('cc-schedule-status')).not.toBeInTheDocument();

    // Closed opening statement status + preexisting plan exceeding debt + edit/remove
    rerender(
      <Wrapper
        key="exceeds"
        todayIso="2026-10-28"
        initial={{
          name: 'Visa PYG',
          currencyId: 'pyg',
          creditLimit: '',
          totalDebtToday: '500000',
          nextClosingDate: '2026-11-24',
          nextDueDate: '2026-12-10',
          hasInstallments: true,
          preexistingInstallments: [
            {
              description: 'Plan Viejo',
              startInstallmentNumber: 1,
              installmentsCount: 2,
              withInterest: false,
              interestPerInstallment: 0,
              principalPerInstallment: 300000,
              firstStatementPeriod: '2026-11',
            },
          ],
        }}
      />,
    );
    expect(screen.getByText(/supera tu deuda total hoy/i)).toBeInTheDocument();

    // Add a new preexisting plan through wizard
    fireEvent.click(screen.getByRole('button', { name: /Agregar compra en cuotas/i }));
    fireEvent.change(screen.getByLabelText('¿Qué compraste?'), { target: { value: 'Laptop' } });
    fireEvent.change(screen.getByLabelText('¿Cuántas cuotas te faltan?'), {
      target: { value: '2' },
    });
    fireEvent.change(screen.getByLabelText('Valor de cada cuota'), { target: { value: '100000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar directo' }));
    expect(screen.getByText('Laptop')).toBeInTheDocument();

    // Edit newly added plan and cancel wizard
    fireEvent.click(screen.getByRole('button', { name: 'Editar Laptop' }));
    expect(screen.getByLabelText('¿Qué compraste?')).toHaveValue('Laptop');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    // Edit again and confirm
    fireEvent.click(screen.getByRole('button', { name: 'Editar Laptop' }));
    fireEvent.change(screen.getByLabelText('¿Qué compraste?'), { target: { value: 'Laptop Pro' } });
    fireEvent.click(screen.getByRole('button', { name: 'Agregar directo' }));
    expect(screen.getByText('Laptop Pro')).toBeInTheDocument();

    // Remove first plan (remaps meta index for Laptop Pro)
    fireEvent.click(screen.getByRole('button', { name: 'Quitar Plan Viejo' }));
    expect(screen.queryByText('Plan Viejo')).not.toBeInTheDocument();
    expect(screen.getByText(/En cuotas:/i)).toBeInTheDocument();

    // Unchecking checkbox clears plans
    fireEvent.click(screen.getByLabelText(/Una parte de esta deuda está en cuotas/i));
    expect(screen.queryByText('Laptop Pro')).not.toBeInTheDocument();

    // Setting debt back to empty resets installments cleanly
    fireEvent.change(screen.getByLabelText('Deuda total hoy'), { target: { value: '' } });
    expect(
      screen.queryByLabelText(/Una parte de esta deuda está en cuotas/i),
    ).not.toBeInTheDocument();
  });
});
