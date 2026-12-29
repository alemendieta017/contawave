import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  AccountType,
  CreditCardsListResponse,
  CreditCardDetailResponse,
} from '@sistema-contable/shared';
import CreditCardsPage from '../app/credit-cards/page';
import CreditCardDetailPage from '../app/credit-cards/[id]/page';
import { StatementCompactBar } from '../components/credit-cards/StatementCompactBar';
import { StatementCloseWorkspace } from '../components/credit-cards/StatementCloseWorkspace';
import { DecayInstallmentModal } from '../components/credit-cards/DecayInstallmentModal';
import { RefundInstallmentModal } from '../components/credit-cards/RefundInstallmentModal';
import { CreditCardInstallmentWizard } from '../components/credit-cards/CreditCardInstallmentWizard';
import {
  CreditCardOnboardingForm,
  validateCreditCardOnboardingDraft,
  type CreditCardOnboardingDraft,
} from '../components/credit-cards/CreditCardOnboardingForm';
import { InstallmentPlanDetailWorkspace } from '../components/credit-cards/InstallmentPlanDetailWorkspace';
import { EditCreditCardModal } from '../components/credit-cards/EditCreditCardModal';
import { PaymentPlanningTab } from '../components/credit-cards/PaymentPlanningTab';
import { api } from '../services/api';

const pushMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
  useParams: () => ({ id: 'cc-1' }),
  useSearchParams: () => new URLSearchParams(),
}));

jest.mock('../services/api', () => ({
  api: {
    creditCards: {
      list: jest.fn(),
      get: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      archive: jest.fn(),
      reactivate: jest.fn(),
      delete: jest.fn(),
      createInstallmentPlan: jest.fn(),
      updateInstallmentPlan: jest.fn(),
      deleteInstallmentPlan: jest.fn(),
      recordPayment: jest.fn(),
      recordRefund: jest.fn(),
      setTransactionCycleOverride: jest.fn(),
      closeOrAdjustStatement: jest.fn(),
      decayInstallmentPlan: jest.fn(),
      refundInstallmentPlan: jest.fn(),
      undoInstallmentPlanTermination: jest.fn(),
      getPaymentPlan: jest.fn(),
      upsertPaymentPlan: jest.fn(),
    },
    accounts: {
      summary: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
  },
}));

const sampleStatement = {
  id: 'st-1',
  period: '2026-10',
  label: 'Octubre 2026',
  closingDate: '2026-10-24',
  dueDate: '2026-11-10',
  nextClosingDate: null,
  nextDueDate: null,
  minimumPayment: 200000,
  closedAt: null,
  closedByCatchup: false,
  needsReview: false,
  lastClosedTotal: null,
  derivedStatus: 'PENDING_CLOSE' as const,
  previousClosingBalance: 1000000,
  paymentsRealized: -400000,
  financedBalance: 600000,
  purchasesAndInstallmentsGross: 500000,
  refundsAndCredits: -100000,
  netPurchasesAndInstallments: 400000,
  financialCharges: 25000,
  balanceAdjustment: 0,
  totalStatement: 1025000,
  futureInstallments: 1200000,
  totalDebt: 2225000,
  forecastPayable: 1025000,
  unpostedInstallmentInterest: 25000,
  deferredMovedOutAmount: 0,
  closingCharges: [],
  closingChargesTransactionId: null,
  balanceAdjustmentTransactionId: null,
  balanceAdjustmentMeta: null,
  movementsCount: 3,
};

const sampleCard = {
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
  creditLimit: 10000000,
  openingDate: '2026-09-01',
  openingTransactionId: null,
  status: 'ACTIVE' as const,
  activePeriod: '2026-10',
  activeStatement: sampleStatement,
  pendingCloseCount: 1,
  pendingClosePeriods: ['2026-10'],
  needsReviewCount: 0,
  totalDebt: 2225000,
  totalDebtBase: 2225000,
  availableCredit: 7775000,
  availableCreditBase: 7775000,
  utilizationPct: 22.3,
  futureInstallments: 1200000,
  futureInstallmentsBase: 1200000,
  activeInstallmentPlansCount: 1,
  canArchive: false,
  archiveBlockReason: 'Debe tener saldo 0',
  canDelete: false,
  deleteBlockReason: 'Tiene movimientos',
  createdAt: '2026-09-01T00:00:00Z',
};

describe('Credit Cards UI (Sub-Spec 01)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: [] });
    (api.currencies.list as jest.Mock).mockResolvedValue([
      {
        id: 'pyg',
        code: 'PYG',
        name: 'Guaraní',
        symbol: '₲',
        decimalPlaces: 0,
        rateToBase: 1,
        isBase: true,
      },
    ]);
  });

  test('renders /credit-cards with official terminology, 3 KPIs, no currency filter, and clickable card navigation', async () => {
    const listRes: CreditCardsListResponse = {
      kpis: {
        totalDebtBase: 2225000,
        totalAvailableCreditBase: 7775000,
        totalCreditLimitBase: 10000000,
        utilizationPct: 22.3,
        activeCardsCount: 1,
        archivedCardsCount: 0,
        totalPendingCloseCount: 1,
        nextDue: {
          creditCardId: 'cc-1',
          creditCardName: 'Visa Itaú',
          period: '2026-10',
          dueDate: '2026-11-10',
          amount: 1025000,
          amountBase: 1025000,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
          isOverdue: false,
        },
      },
      cards: [sampleCard],
      archivedCards: [],
    };
    (api.creditCards.list as jest.Mock).mockResolvedValue(listRes);

    render(<CreditCardsPage />);

    await waitFor(() => {
      expect(screen.getByText('Visa Itaú')).toBeInTheDocument();
    });

    expect(screen.getAllByText(/Línea Disponible/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Cupo disponible/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Extracto Octubre 2026/i)).toBeInTheDocument();
    expect(screen.getByText('Pendiente de cierre')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Visa Itaú'));
    expect(pushMock).toHaveBeenCalledWith('/credit-cards/cc-1');
  });

  test('StatementCompactBar separates Pagos realizados from Reintegros y devoluciones when expanded and integrates cycle selector', () => {
    const onCycleChange = jest.fn();
    render(
      <StatementCompactBar
        statement={sampleStatement}
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
        cycles={[sampleStatement]}
        onCycleChange={onCycleChange}
        actionHref="/credit-cards/cc-1/statements/2026-10"
        actionLabel="Cerrar extracto"
      />,
    );

    expect(screen.getByLabelText('Extracto')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cerrar extracto' })).toBeInTheDocument();
    expect(screen.queryByTestId('statement-breakdown-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ver desglose/i }));

    const panel = screen.getByTestId('statement-breakdown-panel');
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveTextContent('Pagos realizados');
    expect(panel).toHaveTextContent('Reintegros y devoluciones');
    expect(panel).toHaveTextContent('Saldo financiado');
    expect(panel).toHaveTextContent('intereses estimados de cuotas que se confirman al cerrar');
  });

  test('renders /credit-cards/[id] with Tabs 1 & 2 and allows switching to Compras en Cuotas', async () => {
    const detailRes: CreditCardDetailResponse = {
      card: sampleCard,
      cycles: [sampleStatement],
      selectedCycle: { ...sampleStatement, movements: [] },
      installmentPlans: [
        {
          id: 'plan-1',
          creditCardId: 'cc-1',
          purchaseTransactionId: 'tx-p1',
          description: 'Heladera Samsung',
          categoryAccountId: 'cat-1',
          categoryAccountName: 'Hogar',
          interestExpenseAccountId: null,
          interestExpenseAccountName: null,
          purchaseDate: '2026-10-01',
          totalCapital: 1200000,
          startInstallmentNumber: 1,
          installmentsCount: 6,
          remainingInstallmentsCount: 6,
          billedInstallmentsCount: 0,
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
          nextInstallmentPeriod: '2026-11',
          nextInstallmentNumber: 1,
          futureCapital: 1200000,
          installments: [],
          createdAt: '2026-10-01T00:00:00Z',
        },
      ],
    };
    (api.creditCards.get as jest.Mock).mockResolvedValue(detailRes);

    render(<CreditCardDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Visa Itaú')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Cuotas \(1\)/i }));
    expect(screen.getByText('Heladera Samsung')).toBeInTheDocument();
  });
});

describe('Credit Cards UI (Sub-Spec 02)', () => {
  const sampleAccountOptions = [
    {
      id: 'exp-int',
      name: 'Intereses y Cargos Financieros',
      type: AccountType.EXPENSE,
      status: 'ACTIVE' as const,
      isCashOrBank: false,
    },
    {
      id: 'bank-1',
      name: 'Banco Itaú',
      type: AccountType.ASSET,
      status: 'ACTIVE' as const,
      isCashOrBank: true,
    },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('StatementCloseWorkspace renders multi-pending catch-up banner, Closing Charges, 3-tile Balance Adjustment and submits payload', async () => {
    const sepPending = {
      ...sampleStatement,
      id: 'st-sep',
      period: '2026-09',
      label: 'Septiembre 2026',
      closingDate: '2026-09-24',
      dueDate: '2026-10-10',
      totalStatement: 500000,
      movements: [],
    };
    const octPending = {
      ...sampleStatement,
      period: '2026-10',
      label: 'Octubre 2026',
      movements: [
        {
          id: 'mv-1',
          kind: 'PURCHASE' as const,
          transactionId: 'tx-1',
          date: '2026-10-24',
          description: 'Supermercado borde',
          counterpartAccountId: 'exp-int',
          counterpartAccountName: 'Supermercado',
          amount: 200000,
          touchesCash: false,
          originModule: 'MANUAL' as const,
          naturalPeriod: '2026-10',
          effectivePeriod: '2026-10',
          isOverridden: false,
          canEditInline: true,
          canDeferToNext: true,
          canRevertDefer: false,
        },
      ],
    };

    const detailRes: CreditCardDetailResponse = {
      card: {
        ...sampleCard,
        pendingCloseCount: 2,
        pendingClosePeriods: ['2026-09', '2026-10'],
      },
      cycles: [sepPending, octPending],
      selectedCycle: octPending,
      installmentPlans: [],
    };

    (api.creditCards.closeOrAdjustStatement as jest.Mock).mockResolvedValue(detailRes);
    (api.creditCards.setTransactionCycleOverride as jest.Mock).mockResolvedValue(detailRes);

    const onExit = jest.fn();
    render(
      <StatementCloseWorkspace
        detail={detailRes}
        accounts={sampleAccountOptions}
        period="2026-10"
        initialOpenAdjust
        onReload={jest.fn()}
        onNavigatePeriod={jest.fn()}
        onExitToCard={onExit}
      />,
    );

    expect(screen.getByText(/Cerrar extracto · Octubre 2026/i)).toBeInTheDocument();
    expect(screen.getByText(/1 anterior pendiente/i)).toBeInTheDocument();
    expect(screen.getByText('Cerrar y poner al día (2)')).toBeInTheDocument();

    // Test Pasar al próximo on border movement
    fireEvent.click(screen.getByRole('button', { name: /Pasar al próximo/i }));
    await waitFor(() => {
      expect(api.creditCards.setTransactionCycleOverride).toHaveBeenCalledWith(
        'cc-1',
        'tx-1',
        { targetStatementPeriod: '2026-11' },
        '2026-10',
      );
    });

    // Enter bank total triggering 3-tile selector
    const bankInput = screen.getByLabelText(/Total del extracto según tu banco/i);
    fireEvent.change(bankInput, { target: { value: '1050000' } });
    expect(screen.getAllByText('Ajuste de saldo').length).toBeGreaterThan(0);

    // Submit close
    fireEvent.click(screen.getByRole('button', { name: /Cerrar y poner al día \(2\)/i }));
    await waitFor(() => {
      expect(api.creditCards.closeOrAdjustStatement).toHaveBeenCalledWith(
        'cc-1',
        '2026-10',
        expect.objectContaining({
          catchUpOlderPending: true,
          balanceAdjustment: expect.objectContaining({
            bankTotal: 1050000,
            counterpartType: 'CAPITAL_ADJUSTMENT',
          }),
        }),
      );
      expect(onExit).toHaveBeenCalled();
    });
  });

  test('DecayInstallmentModal & RefundInstallmentModal submit cleanly', async () => {
    const plan = {
      id: 'plan-1',
      creditCardId: 'cc-1',
      purchaseTransactionId: 'tx-p1',
      description: 'Notebook',
      categoryAccountId: 'exp-int',
      categoryAccountName: 'Tecnología',
      interestExpenseAccountId: null,
      interestExpenseAccountName: null,
      purchaseDate: '2026-10-01',
      totalCapital: 1200000,
      startInstallmentNumber: 1,
      installmentsCount: 3,
      remainingInstallmentsCount: 2,
      billedInstallmentsCount: 1,
      withInterest: false,
      isPreexisting: false,
      status: 'ACTIVE' as const,
      terminatedAtDate: null,
      terminatedStatementPeriod: null,
      acceleratedCapitalAmount: null,
      refundedBilledCapital: null,
      decayFeeTransactionId: null,
      refundTransactionId: null,
      canUndoTermination: false,
      nextInstallmentPeriod: '2026-11',
      nextInstallmentNumber: 2,
      futureCapital: 800000,
      installments: [
        {
          id: 'i1',
          planId: 'plan-1',
          installmentNumber: 1,
          targetStatementPeriod: '2026-10',
          principalAmount: 400000,
          interestAmount: 0,
          interestTransactionId: null,
          absorbedByCatchup: false,
          status: 'SCHEDULED' as const,
        },
        {
          id: 'i2',
          planId: 'plan-1',
          installmentNumber: 2,
          targetStatementPeriod: '2026-11',
          principalAmount: 400000,
          interestAmount: 0,
          interestTransactionId: null,
          absorbedByCatchup: false,
          status: 'SCHEDULED' as const,
        },
      ],
      createdAt: '2026-10-01T00:00:00Z',
    };

    const onDecay = jest.fn().mockResolvedValue(undefined);
    const { rerender } = render(
      <DecayInstallmentModal
        isOpen
        onClose={jest.fn()}
        card={sampleCard}
        plan={plan}
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
        accounts={sampleAccountOptions}
        onSubmit={onDecay}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Comisión o cargo bancario/i), {
      target: { value: '25000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar adelanto/i }));
    await waitFor(() => {
      expect(onDecay).toHaveBeenCalledWith('plan-1', expect.objectContaining({ decayFee: 25000 }));
    });

    const onRefund = jest.fn().mockResolvedValue(undefined);
    rerender(
      <RefundInstallmentModal
        isOpen
        onClose={jest.fn()}
        card={sampleCard}
        cycles={[sampleStatement]}
        plan={plan}
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
        accounts={sampleAccountOptions}
        onSubmit={onRefund}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Confirmar devolución/i }));
    await waitFor(() => {
      expect(onRefund).toHaveBeenCalledWith(
        'plan-1',
        expect.objectContaining({ counterpartAccountId: 'exp-int' }),
      );
    });
  });
});

describe('Credit Cards UI (Sub-Spec 03)', () => {
  test('PaymentPlanningTab renders 12 rows, soft warnings, inline edits and Resetear a Totalero (100%)', async () => {
    const sampleRows = Array.from({ length: 12 }, (_, idx) => {
      const m = ((9 + idx) % 12) + 1;
      const y = 2026 + Math.floor((9 + idx) / 12);
      const periodStr = `${y}-${String(m).padStart(2, '0')}`;
      return {
        duePeriod: periodStr,
        duePeriodLabel: `Mes ${periodStr}`,
        statementPeriod: periodStr,
        statementClosingDate: `${periodStr}-24`,
        statementDueDate: `${periodStr}-10`,
        periodStatus: (idx === 0 ? 'ACTUAL' : 'PROYECTADO') as 'ACTUAL' | 'PROYECTADO',
        baseDue: idx === 0 ? 1000000 : 0,
        carryFinancedIn: 0,
        carryPlannedUsageIn: 0,
        carryCreditIn: 0,
        creditApplied: 0,
        debtOfMonth: idx === 0 ? 1000000 : 0,
        plannedUsage: 0,
        realCardPurchasesInMonth: 0,
        effectivePlannedUsage: 0,
        plannedPayment: null,
        effectivePayment: idx === 0 ? 1000000 : 0,
        isTotalero: true,
        paidAfterClosing: 0,
        forecastOutflowNative: idx === 0 ? 1000000 : 0,
        forecastOutflowBase: idx === 0 ? 1000000 : 0,
        forecastInflowNative: 0,
        forecastInflowBase: 0,
        endingFinanced: 0,
        endingCreditBalance: 0,
        futureInstallmentsCapital: 0,
        projectedTotalBalance: 0,
        minimumPayment: idx === 0 ? 300000 : null,
        statusLabel: 'TOTALERO' as const,
        warnings: [],
      };
    });

    const planRes = {
      creditCardId: 'cc-1',
      currencyCode: 'PYG',
      currencySymbol: '₲',
      decimalPlaces: 0,
      rateToBase: 1,
      creditLimit: 10000000,
      monthsCount: 12,
      rows: sampleRows,
      warnings: [
        {
          code: 'EXCEEDS_CREDIT_LIMIT' as const,
          duePeriod: '2026-10',
          severity: 'warning' as const,
          message: 'El saldo proyectado supera tu línea de crédito.',
        },
      ],
      summary: {
        totalPlannedUsageNative: 0,
        totalPlannedUsageBase: 0,
        totalPlannedPaymentsNative: 1000000,
        totalPlannedPaymentsBase: 1000000,
        monthsWithFinancingCount: 0,
        monthsExceedingLimitCount: 1,
        endingCreditBalanceNative: 0,
      },
    };

    (api.creditCards.getPaymentPlan as jest.Mock).mockResolvedValue(planRes);
    (api.creditCards.upsertPaymentPlan as jest.Mock).mockResolvedValue(planRes);

    render(
      <PaymentPlanningTab
        card={sampleCard}
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Planificación de pagos (12 meses)')).toBeInTheDocument();
    });

    expect(screen.getByTestId('payment-plan-warnings')).toHaveTextContent(
      'El saldo proyectado supera tu línea de crédito.',
    );

    // Edit Consumos estimados and Pago planificado for row 0
    const usageInput = screen.getByLabelText(/Consumos estimados Mes 2026-10/i);
    const payInput = screen.getByLabelText(/Pago planificado Mes 2026-10/i);
    fireEvent.change(usageInput, { target: { value: '500000' } });
    fireEvent.change(payInput, { target: { value: '400000' } });

    // Live recalculation + sticky unsaved changes bar
    expect(screen.getByTestId('ending-financed-2026-10')).toHaveTextContent('600.000');
    expect(screen.getByTestId('payment-plan-dirty-bar')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Guardar planificación/i }));
    await waitFor(() => {
      expect(api.creditCards.upsertPaymentPlan).toHaveBeenCalledWith(
        'cc-1',
        expect.objectContaining({
          resetToTotalero: false,
          items: expect.arrayContaining([
            expect.objectContaining({
              duePeriod: '2026-10',
              plannedUsage: 500000,
              plannedPayment: 400000,
            }),
          ]),
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Pagar todo al día/i }));
    await waitFor(() => {
      expect(api.creditCards.upsertPaymentPlan).toHaveBeenCalledWith(
        'cc-1',
        expect.objectContaining({ resetToTotalero: true }),
      );
    });
  });

  it('runs CreditCardInstallmentWizard 2-step flow and edits/recalculates preview', async () => {
    const onConfirm = jest.fn();
    render(
      <CreditCardInstallmentWizard
        mode="PREEXISTING"
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
        defaultClosingDay={18}
        defaultDueDay={6}
        openCyclePeriod="2027-01"
        closedOpeningStatement={{
          period: '2026-12',
          closingDate: '2026-12-18',
          dueDate: '2027-01-06',
        }}
        onCancel={jest.fn()}
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText('¿Cuándo pagás la próxima cuota?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Vence 06\/01/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Vence 06\/02/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/¿Qué compraste\?/i), {
      target: { value: 'Heladera' },
    });
    fireEvent.change(screen.getByLabelText(/¿Cuántas cuotas te faltan\?/i), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText(/Valor de cada cuota/i), {
      target: { value: '500000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Vence 06\/01/i }));
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));

    expect(
      screen.getByText('Podés ajustar cualquier cuota antes de confirmar.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirmar cuotas/i }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          description: 'Heladera',
          totalCapital: 1500000,
          firstStatementPeriod: '2026-12',
        }),
      );
    });
  });

  it('shows progressive disclosure & futureInstallments warning in EditCreditCardModal', async () => {
    const onUpdated = jest.fn();
    (api.creditCards.update as jest.Mock).mockResolvedValue({
      card: sampleCard,
      cycles: [sampleStatement],
      selectedCycle: { ...sampleStatement, movements: [] },
      installmentPlans: [],
    });

    render(
      <EditCreditCardModal
        isOpen
        onClose={jest.fn()}
        card={{
          ...sampleCard,
          totalDebt: 2200000,
          futureInstallments: 1200000,
        }}
        openCycle={{ ...sampleStatement, derivedStatus: 'OPEN' }}
        accounts={[]}
        onUpdated={onUpdated}
        onDeleted={jest.fn()}
      />,
    );

    // No delta panel initially
    expect(screen.queryByTestId('balance-delta-panel')).not.toBeInTheDocument();
    expect(screen.getByText('Editar tarjeta')).toBeInTheDocument();
    expect(screen.queryByText(/Conciliar/i)).not.toBeInTheDocument();

    // Decrease debt below futureInstallments (2.2M -> 800k)
    fireEvent.change(screen.getByLabelText(/Deuda total hoy/i), {
      target: { value: '800000' },
    });

    expect(screen.getByTestId('balance-delta-panel')).toBeInTheDocument();
    expect(screen.getByText('Pagué desde mi cuenta')).toBeInTheDocument();
    expect(screen.getByText('Descuento o devolución')).toBeInTheDocument();
    expect(screen.getByText(/en cuotas futuras pendientes/i)).toBeInTheDocument();

    // Flip sign to increase (800k -> 2.5M)
    fireEvent.change(screen.getByLabelText(/Deuda total hoy/i), {
      target: { value: '2500000' },
    });
    expect(screen.getByText('Gasto o cargo no registrado')).toBeInTheDocument();
    expect(screen.getByText('Adelanto a mi cuenta')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Guardar cambios/i }));
    await waitFor(() => {
      expect(api.creditCards.update).toHaveBeenCalledWith(
        'cc-1',
        expect.objectContaining({
          balanceAdjustment: expect.objectContaining({
            targetTotalDebt: 2500000,
            counterpartType: 'CAPITAL_ADJUSTMENT',
          }),
        }),
      );
    });
  });

  it('edits pending installments with balance guard and Wizard Helper Undo in InstallmentPlanDetailWorkspace', async () => {
    const samplePlan = {
      id: 'plan-1',
      creditCardId: 'cc-1',
      purchaseTransactionId: 'tx-p1',
      description: 'Notebook',
      categoryAccountId: 'cat-1',
      categoryAccountName: 'Tecnología',
      interestExpenseAccountId: null,
      interestExpenseAccountName: null,
      purchaseDate: '2026-10-01',
      totalCapital: 1500000,
      startInstallmentNumber: 1,
      installmentsCount: 3,
      remainingInstallmentsCount: 2,
      billedInstallmentsCount: 1,
      withInterest: false,
      isPreexisting: false,
      status: 'ACTIVE' as const,
      terminatedAtDate: null,
      terminatedStatementPeriod: null,
      acceleratedCapitalAmount: null,
      refundedBilledCapital: null,
      decayFeeTransactionId: null,
      refundTransactionId: null,
      canUndoTermination: false,
      nextInstallmentPeriod: '2026-11',
      nextInstallmentNumber: 2,
      futureCapital: 1000000,
      createdAt: '2026-10-01T00:00:00.000Z',
      installments: [
        {
          id: 'i-1',
          planId: 'plan-1',
          installmentNumber: 1,
          targetStatementPeriod: '2026-10',
          principalAmount: 500000,
          interestAmount: 0,
          interestTransactionId: null,
          absorbedByCatchup: false,
          status: 'SCHEDULED' as const,
          isLocked: true,
        },
        {
          id: 'i-2',
          planId: 'plan-1',
          installmentNumber: 2,
          targetStatementPeriod: '2026-11',
          principalAmount: 500000,
          interestAmount: 0,
          interestTransactionId: null,
          absorbedByCatchup: false,
          status: 'SCHEDULED' as const,
          isLocked: false,
        },
        {
          id: 'i-3',
          planId: 'plan-1',
          installmentNumber: 3,
          targetStatementPeriod: '2026-12',
          principalAmount: 500000,
          interestAmount: 0,
          interestTransactionId: null,
          absorbedByCatchup: false,
          status: 'SCHEDULED' as const,
          isLocked: false,
        },
      ],
    };

    const closedOct = { ...sampleStatement, period: '2026-10', closedAt: '2026-10-24T12:00:00Z' };
    const openNov = {
      ...sampleStatement,
      period: '2026-11',
      label: 'Noviembre 2026',
      closedAt: null,
      derivedStatus: 'OPEN' as const,
    };

    (api.creditCards.updateInstallmentPlan as jest.Mock).mockResolvedValue({
      card: sampleCard,
      cycles: [closedOct, openNov],
      selectedCycle: { ...openNov, movements: [] },
      installmentPlans: [samplePlan],
    });

    render(
      <InstallmentPlanDetailWorkspace
        detail={{
          card: sampleCard,
          cycles: [closedOct, openNov],
          selectedCycle: { ...openNov, movements: [] },
          installmentPlans: [samplePlan],
        }}
        plan={samplePlan}
        accounts={[]}
        onUpdated={jest.fn()}
        onDeleted={jest.fn()}
      />,
    );

    // Edit cuota #2 capital -> imbalance alert + Cuadrar en última cuota
    fireEvent.change(screen.getByLabelText('Capital cuota 2'), {
      target: { value: '600000' },
    });
    expect(screen.getByRole('button', { name: /Cuadrar en última cuota/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cuadrar en última cuota/i }));

    // Collapsible Wizard Helper + Undo
    fireEvent.click(screen.getByRole('button', { name: /Recalcular cuotas pendientes/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aplicar a cuotas pendientes/i }));
    expect(screen.getByRole('button', { name: /Deshacer/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Deshacer/i }));

    // Save balanced edit
    const saveBtns = screen.getAllByRole('button', { name: /Guardar cambios/i });
    fireEvent.click(saveBtns[0]);
    await waitFor(() => {
      expect(api.creditCards.updateInstallmentPlan).toHaveBeenCalledWith(
        'cc-1',
        'plan-1',
        expect.objectContaining({
          pendingInstallments: [
            expect.objectContaining({ principalAmount: 600000 }),
            expect.objectContaining({ principalAmount: 400000 }),
          ],
        }),
      );
    });
  });

  it('shows autocompleted next-month dates by default in StatementCloseWorkspace', () => {
    render(
      <StatementCloseWorkspace
        detail={{
          card: { ...sampleCard, defaultClosingDay: 24, defaultDueDay: 10 },
          cycles: [sampleStatement],
          selectedCycle: { ...sampleStatement, movements: [] },
          installmentPlans: [],
        }}
        accounts={[]}
        period="2026-10"
        onReload={jest.fn()}
        onNavigatePeriod={jest.fn()}
        onExitToCard={jest.fn()}
      />,
    );

    expect(screen.getByLabelText(/Próximo cierre \(opcional\)/i)).toHaveValue('2026-11-24');
    expect(screen.getByLabelText(/Próximo vencimiento \(opcional\)/i)).toHaveValue('2026-12-10');
  });

  it('shows projected due-month range and Extracto (Vence) due dates in CreditCardInstallmentWizard', () => {
    render(
      <CreditCardInstallmentWizard
        mode="PREEXISTING"
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
        defaultClosingDay={18}
        defaultDueDay={6}
        openCyclePeriod="2027-01"
        closedOpeningStatement={{
          period: '2026-12',
          closingDate: '2026-12-18',
          dueDate: '2027-01-06',
        }}
        initialValue={{
          description: 'Notebook cuotas',
          remainingCount: 3,
          startInstallmentNumber: 1,
          firstStatementPeriod: '2026-12',
          installmentAmount: 500000,
        }}
        onCancel={jest.fn()}
        onConfirm={jest.fn()}
      />,
    );

    expect(
      screen.getByText(/Se proyectarán 3 pagos: Enero 2027 → Marzo 2027/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByText('Extracto (Vence)')).toBeInTheDocument();
    expect(screen.getByText(/Diciembre 2026 \(06\/01\)/i)).toBeInTheDocument();
  });

  it('clears hidden preexistingInstallments when totalDebtToday goes back to 0', () => {
    function OnboardingHarness() {
      const [draft, setDraft] = React.useState<CreditCardOnboardingDraft>({
        name: 'Visa Oro',
        currencyId: 'cur-pyg',
        creditLimit: '',
        totalDebtToday: '1000000',
        nextClosingDate: '2026-11-20',
        nextDueDate: '2026-12-05',
        hasInstallments: true,
        preexistingInstallments: [
          {
            description: 'TV',
            startInstallmentNumber: 1,
            installmentsCount: 2,
            withInterest: false,
            interestPerInstallment: 0,
            firstStatementPeriod: '2026-11',
            installments: [
              {
                installmentNumber: 1,
                targetStatementPeriod: '2026-11',
                principalAmount: 500000,
                interestAmount: 0,
              },
              {
                installmentNumber: 2,
                targetStatementPeriod: '2026-12',
                principalAmount: 500000,
                interestAmount: 0,
              },
            ],
          },
        ],
      });
      const validation = validateCreditCardOnboardingDraft(draft, 0);
      return (
        <div>
          <CreditCardOnboardingForm
            draft={draft}
            onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
            selectedCurrency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
          />
          <div data-testid="validation-error">{validation.error ?? 'VALID'}</div>
          <div data-testid="plans-count">{draft.preexistingInstallments?.length ?? 0}</div>
        </div>
      );
    }

    render(<OnboardingHarness />);
    expect(screen.getByTestId('plans-count')).toHaveTextContent('1');
    expect(screen.getByTestId('validation-error')).toHaveTextContent('VALID');

    // Return totalDebtToday to 0 -> preexistingInstallments must be cleared and draft stays valid
    fireEvent.change(screen.getByLabelText(/Deuda total hoy/i), { target: { value: '0' } });
    expect(screen.getByTestId('plans-count')).toHaveTextContent('0');
    expect(screen.getByTestId('validation-error')).toHaveTextContent('VALID');
  });

  it('preserves manually editedRows when advancing to preview without changing Step 1, and resets when a Step 1 parameter changes', () => {
    render(
      <CreditCardInstallmentWizard
        mode="PREEXISTING"
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
        defaultClosingDay={20}
        defaultDueDay={5}
        openCyclePeriod="2026-11"
        initialValue={{
          description: 'Aire acondicionado',
          remainingCount: 2,
          startInstallmentNumber: 1,
          firstStatementPeriod: '2026-11',
          withInterest: false,
          baseInput: 'PMT',
          installmentAmount: 500000,
          editedRows: [
            {
              installmentNumber: 1,
              targetStatementPeriod: '2026-11',
              principalAmount: 650000,
              interestAmount: 0,
            },
            {
              installmentNumber: 2,
              targetStatementPeriod: '2026-12',
              principalAmount: 350000,
              interestAmount: 0,
            },
          ],
        }}
        onCancel={jest.fn()}
        onConfirm={jest.fn()}
      />,
    );

    // Go to Step 2 without touching Step 1 -> custom rows must be preserved
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByLabelText(/Capital cuota 1/i)).toHaveValue('650.000');
    expect(screen.getByLabelText(/Capital cuota 2/i)).toHaveValue('350.000');

    // Go back to Step 1 and change startInstallmentNumber -> preview must recalculate
    fireEvent.click(screen.getByRole('button', { name: /Volver a datos/i }));
    fireEvent.change(screen.getByLabelText(/Número de la próxima cuota/i), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Ver preview de cuotas/i }));
    expect(screen.getByLabelText(/Capital cuota 2/i)).toHaveValue('500.000');
    expect(screen.getByLabelText(/Capital cuota 3/i)).toHaveValue('500.000');
  });

  test('PaymentPlanningTab applies advance payment live to next month and warns on permanent surplus', async () => {
    const sampleRows = Array.from({ length: 12 }, (_, idx) => {
      const m = (idx % 12) + 1;
      const y = 2027 + Math.floor(idx / 12);
      const periodStr = `${y}-${String(m).padStart(2, '0')}`;
      const baseDue = idx === 1 ? 9001977 : 0;
      return {
        duePeriod: periodStr,
        duePeriodLabel: `Mes ${periodStr}`,
        statementPeriod: periodStr,
        statementClosingDate: `${periodStr}-18`,
        statementDueDate: `${periodStr}-06`,
        periodStatus: (idx === 0 ? 'ACTUAL' : 'PROYECTADO') as 'ACTUAL' | 'PROYECTADO',
        baseDue,
        carryFinancedIn: 0,
        carryPlannedUsageIn: 0,
        carryCreditIn: 0,
        creditApplied: 0,
        debtOfMonth: baseDue,
        plannedUsage: 0,
        realCardPurchasesInMonth: 0,
        effectivePlannedUsage: 0,
        plannedPayment: null,
        effectivePayment: baseDue,
        isTotalero: true,
        paidAfterClosing: 0,
        forecastOutflowNative: baseDue,
        forecastOutflowBase: baseDue,
        forecastInflowNative: 0,
        forecastInflowBase: 0,
        endingFinanced: 0,
        endingCreditBalance: 0,
        futureInstallmentsCapital: 0,
        projectedTotalBalance: 0,
        minimumPayment: null,
        statusLabel: 'TOTALERO' as const,
        warnings: [],
      };
    });

    const planRes = {
      creditCardId: 'cc-1',
      currencyCode: 'PYG',
      currencySymbol: '₲',
      decimalPlaces: 0,
      rateToBase: 1,
      creditLimit: 15000000,
      monthsCount: 12,
      cascadeBaseState: {
        initialCreditBalance: 0,
        paidInWindow0: 0,
        paidAfterClosing1InM0: 0,
      },
      rows: sampleRows,
      warnings: [],
      summary: {
        totalPlannedUsageNative: 0,
        totalPlannedUsageBase: 0,
        totalPlannedPaymentsNative: 9001977,
        totalPlannedPaymentsBase: 9001977,
        monthsWithFinancingCount: 0,
        monthsExceedingLimitCount: 0,
        endingCreditBalanceNative: 0,
      },
    };

    (api.creditCards.getPaymentPlan as jest.Mock).mockResolvedValue(planRes);

    render(
      <PaymentPlanningTab
        card={sampleCard}
        currency={{ code: 'PYG', symbol: '₲', decimalPlaces: 0 }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Planificación de pagos (12 meses)')).toBeInTheDocument();
    });

    const janPayInput = screen.getByLabelText(/Pago planificado Mes 2027-01/i);
    fireEvent.change(janPayInput, { target: { value: '9001977' } });

    expect(screen.getByTestId('ending-financed-2027-01')).toHaveTextContent('9.001.977');
    expect(screen.getAllByText('Adelanto').length).toBeGreaterThan(0);
    expect(screen.getByTestId('debt-of-month-2027-02')).toHaveTextContent('0');
    expect(screen.getByTestId('debt-of-month-2027-02')).toHaveTextContent('Cubierto con adelanto');

    // Overshoot past total 12m debt to trigger UNAPPLIED_CREDIT_BALANCE
    fireEvent.change(janPayInput, { target: { value: '12000000' } });
    expect(screen.getByTestId('payment-plan-warnings')).toHaveTextContent(
      'superan la deuda proyectada de los próximos 12 meses',
    );
  });

  test('EditCreditCardModal always renders disabled Eliminar tarjeta button with deleteBlockReason when canDelete is false', () => {
    render(
      <EditCreditCardModal
        isOpen
        onClose={jest.fn()}
        card={{
          ...sampleCard,
          canDelete: false,
          deleteBlockReason:
            'Tiene 2 movimientos registrados. Elimínalos primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.',
        }}
        accounts={[]}
        onUpdated={jest.fn()}
        onDeleted={jest.fn()}
      />,
    );

    const deleteBtn = screen.getByRole('button', { name: /Eliminar tarjeta/i });
    expect(deleteBtn).toBeDisabled();
    expect(
      screen.getByText(
        'Tiene 2 movimientos registrados. Elimínalos primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.',
      ),
    ).toBeInTheDocument();
  });
});
