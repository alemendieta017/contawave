import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DashboardSummaryResponse } from '@sistema-contable/shared';
import DashboardBentoView from '../components/dashboard/DashboardBentoView';
import {
  formatShortPeriodLabel,
  formatFullPeriodLabel,
} from '../components/dashboard/NetWorthEvolutionCard';
import { api } from '../services/api';

jest.mock('recharts', () => {
  const Original = jest.requireActual('recharts');
  return {
    ...Original,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 600, height: 300 }}>{children}</div>
    ),
  };
});

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 'u-1', fullName: 'Alejandro Mendieta' },
  }),
}));

jest.mock('../services/api', () => ({
  api: {
    dashboard: {
      summary: jest.fn(),
    },
  },
}));

const baseSummary: DashboardSummaryResponse = {
  period: '2026-12',
  baseCurrency: { code: 'PYG', symbol: '₲', decimalPlaces: 0 },
  kpis: {
    netWorth: 12000000,
    totalAssets: 15000000,
    totalLiabilities: 3000000,
    netWorthChange12Months: 2000000,
    netWorthChangePercentage: 20,
    availableCashTotal: 5000000,
    availableCashAccounts: [
      { id: 'c1', name: 'Itaú', balance: 2500000 },
      { id: 'c2', name: 'ueno', balance: 1500000 },
      { id: 'c3', name: 'Efectivo', balance: 600000 },
      { id: 'c4', name: 'Billetera', balance: 400000 },
    ],
    monthlyIncome: 8000000,
    monthlyExpense: 5000000,
    monthlyNetResult: 3000000,
    profitMarginPercentage: 37.5,
  },
  cashFlowForecast: [
    {
      period: '2026-12',
      label: 'Dic 26',
      isActual: true,
      isCurrent: true,
      initialCash: 2000000,
      inflows: 8000000,
      outflows: 5000000,
      netFlow: 3000000,
      finalCash: 5000000,
    },
  ],
  netWorthEvolution: {
    history: [
      {
        period: '2026-11',
        date: '2026-11-30',
        assets: 14000000,
        liabilities: 3000000,
        netWorth: 11000000,
      },
      {
        period: '2026-12',
        date: '2026-12-31',
        assets: 15000000,
        liabilities: 3000000,
        netWorth: 12000000,
      },
    ],
    latest: { assets: 15000000, liabilities: 3000000, netWorth: 12000000 },
    change12Months: 2000000,
    changePercentage: 20,
  },
  categoryDistribution: {
    expenses: [{ accountId: 'e1', accountName: 'Alimentación', amount: 3000000, percentage: 60 }],
    income: [{ accountId: 'i1', accountName: 'Salario', amount: 8000000, percentage: 100 }],
  },
  budgetControl: {
    hasBudget: true,
    periodId: 'p-1',
    totalPlanned: 6000000,
    totalActual: 5000000,
    executionPercentage: 83.3,
    exceededCount: 1,
    warningCount: 0,
    items: [
      {
        accountId: 'e1',
        accountName: 'Alimentación',
        planned: 2000000,
        actual: 2200000,
        executionPercentage: 110,
        status: 'EXCEEDED',
      },
    ],
  },
  upcomingObligations: [
    {
      id: 'cc-1',
      source: 'CREDIT_CARD',
      title: 'Visa Itaú',
      subtitle: 'Dic 2026',
      dueDate: '2026-12-20',
      daysUntilDue: 2,
      status: 'UPCOMING',
      direction: 'PAYABLE',
      amount: 1200000,
      href: '/credit-cards/card-1',
    },
    {
      id: 'loan-1',
      source: 'LOAN',
      title: 'Préstamo Auto',
      subtitle: 'Cuota 3/12',
      dueDate: '2026-12-18',
      daysUntilDue: 0,
      status: 'DUE_TODAY',
      direction: 'PAYABLE',
      amount: 900000,
      href: '/loans/loan-1',
    },
    {
      id: 'com-1',
      source: 'COMMITMENT',
      title: 'Alquiler',
      subtitle: 'Inmobiliaria',
      dueDate: '2026-12-15',
      daysUntilDue: -3,
      status: 'OVERDUE',
      direction: 'PAYABLE',
      amount: 2500000,
      href: '/commitments/com-1',
    },
  ],
  recentTransactions: [
    {
      id: 'tx-1',
      accountingDate: '2026-12-18',
      description: 'Supermercado Stock',
      primaryAccountName: 'Alimentación',
      counterpartyAccountName: 'Itaú',
      amountBase: 350000,
      kind: 'EXPENSE',
    },
  ],
};

describe('DashboardBentoView', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.dashboard.summary as jest.Mock).mockResolvedValue(baseSummary);
  });

  test('renders 4 Bento rows with exact Top 2 + Otras N cuentas rule and Margen badge', async () => {
    render(<DashboardBentoView />);

    await waitFor(() => {
      expect(screen.getByText('Patrimonio neto')).toBeInTheDocument();
    });

    // Row 1
    expect(screen.getByText('Hola, Alejandro')).toBeInTheDocument();
    expect(screen.getByText('Efectivo disponible')).toBeInTheDocument();
    expect(screen.getByText('Itaú')).toBeInTheDocument();
    expect(screen.getByText('ueno')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Otras 2 cuentas/i })).toHaveAttribute(
      'href',
      '/accounts',
    );
    expect(screen.getByText('Resultado del mes')).toBeInTheDocument();
    expect(screen.getByText('Margen 37.5%')).toBeInTheDocument();
    expect(screen.queryByText(/Balance del Mes/i)).not.toBeInTheDocument();

    // Row 2: toggle category donut in memory without extra API call
    expect(screen.getByText('Gastos por categoría')).toBeInTheDocument();
    expect(api.dashboard.summary).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('tab', { name: 'Ingresos' }));
    expect(screen.getByText('Ingresos por categoría')).toBeInTheDocument();
    expect(api.dashboard.summary).toHaveBeenCalledTimes(1);

    // Row 3
    expect(screen.getByText('Evolución del patrimonio')).toBeInTheDocument();
    expect(screen.getByText('Presupuesto')).toBeInTheDocument();

    // Row 4: obligations filter and deep links
    expect(screen.getByRole('link', { name: /Visa Itaú/i })).toHaveAttribute(
      'href',
      '/credit-cards/card-1',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Tarjetas' }));
    expect(screen.getByText('Visa Itaú')).toBeInTheDocument();
    expect(screen.queryByText('Préstamo Auto')).not.toBeInTheDocument();

    expect(screen.getByText('Supermercado Stock')).toBeInTheDocument();
  });

  test('displays all liquid accounts directly when length <= 3 and shows Actual button on period shift', async () => {
    (api.dashboard.summary as jest.Mock).mockResolvedValue({
      ...baseSummary,
      kpis: {
        ...baseSummary.kpis,
        availableCashAccounts: baseSummary.kpis.availableCashAccounts.slice(0, 3),
      },
      budgetControl: {
        hasBudget: false,
        periodId: null,
        totalPlanned: 0,
        totalActual: 0,
        executionPercentage: 0,
        exceededCount: 0,
        warningCount: 0,
        items: [],
      },
      recentTransactions: [],
    });

    render(<DashboardBentoView />);

    await waitFor(() => {
      expect(screen.getByText('Efectivo')).toBeInTheDocument();
    });
    expect(screen.queryByText(/Otras /i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Planificar mes' })).toHaveAttribute(
      'href',
      '/budgets/matrix',
    );
    expect(screen.getByRole('link', { name: 'Registrar movimiento' })).toHaveAttribute(
      'href',
      '/transactions/new',
    );

    // Shift period back -> Actual button appears
    fireEvent.click(screen.getByRole('button', { name: 'Mes anterior' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Actual' })).toBeInTheDocument();
    });
    expect(api.dashboard.summary).toHaveBeenCalledTimes(2);
  });

  test('formats NetWorthEvolutionCard period labels as Spanish Mes Año', () => {
    expect(formatShortPeriodLabel('2026-08')).toBe('Ago 26');
    expect(formatShortPeriodLabel('2026-12')).toBe('Dic 26');
    expect(formatShortPeriodLabel('2027-12')).toBe('Dic 27');
    expect(formatShortPeriodLabel('2026-01')).toBe('Ene 26');
    expect(formatFullPeriodLabel('2026-08')).toBe('Agosto 2026');
    expect(formatFullPeriodLabel('2026-12')).toBe('Diciembre 2026');
    expect(formatShortPeriodLabel('invalid')).toBe('invalid');
  });
});
