import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import BudgetControlPage from '../app/budgets/control/page';
import { api } from '../services/api';
import {
  BudgetControlResponse,
  BudgetGaugeStatus,
  BudgetMatrixSectionKey,
  CashFlowDirection,
} from '@sistema-contable/shared';

jest.mock('../services/api', () => ({
  api: {
    periods: {
      list: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
    budgets: {
      getControl: jest.fn(),
    },
  },
}));

jest.mock('../components/budgets/BudgetTransferModal', () => ({
  BudgetTransferModal: ({
    periodId,
    initialSourceAccountId,
    onClose,
    onSuccess,
  }: {
    periodId: string;
    initialSourceAccountId?: string;
    onClose: () => void;
    onSuccess: () => void;
  }) => (
    <div data-testid="budget-transfer-modal">
      <span data-testid="modal-period-id">{periodId}</span>
      <span data-testid="modal-source-id">{initialSourceAccountId ?? 'none'}</span>
      <button type="button" onClick={onClose}>
        Cerrar Modal
      </button>
      <button type="button" onClick={onSuccess}>
        Confirmar Modal
      </button>
    </div>
  ),
}));

const currentMonth = new Date().toISOString().substring(0, 7);

const mockCurrencies = [
  { id: 'cur-pyg', code: 'PYG', name: 'Guaraní', symbol: '₲', decimalPlaces: 0, isBase: true },
];

const mockPeriods = [
  {
    id: 'p-current',
    name: currentMonth,
    startDate: `${currentMonth}-01`,
    endDate: `${currentMonth}-28`,
    status: 'OPEN',
  },
  {
    id: 'p-closed',
    name: '2025-13-extra',
    startDate: '2025-01-01',
    endDate: '2025-01-31',
    status: 'CLOSED',
  },
  {
    id: 'p-custom',
    name: 'AnualEspecial',
    startDate: '2024-01-01',
    endDate: '2024-12-31',
    status: 'OPEN',
  },
];

function buildControlResponse(
  overrides: Partial<BudgetControlResponse> = {},
): BudgetControlResponse {
  return {
    periodId: 'p-current',
    periodName: currentMonth,
    friendlyName: currentMonth,
    isLocked: false,
    summary: {
      totalBudgeted: 1000000,
      totalExecuted: 400000,
      totalCommitted: 100000,
      totalAvailable: 500000,
      overallConsumptionPercentage: 50,
      overallGaugeStatus: BudgetGaugeStatus.NORMAL,
    },
    sections: [
      {
        sectionKey: BudgetMatrixSectionKey.INGRESOS,
        sectionTitle: 'Ingresos Operativos',
        budgeted: 1000000,
        executed: 800000,
        committed: 0,
        available: 200000,
        consumptionPercentage: 80,
        gaugeStatus: BudgetGaugeStatus.NORMAL,
        items: [
          {
            accountId: 'acc-inc-1',
            accountCode: '4.1.01',
            accountName: 'Salario Principal',
            cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
            budgeted: 1000000,
            executed: 800000,
            committed: 0,
            available: 200000,
            consumptionPercentage: 80,
            gaugeStatus: BudgetGaugeStatus.NORMAL,
          },
        ],
      },
      {
        sectionKey: BudgetMatrixSectionKey.GASTOS_VIDA,
        sectionTitle: 'Gastos de Vida',
        budgeted: 500000,
        executed: 450000,
        committed: 0,
        available: 50000,
        consumptionPercentage: 90,
        gaugeStatus: BudgetGaugeStatus.WARNING,
        items: [
          {
            accountId: 'acc-exp-1',
            accountCode: '5.1.01',
            accountName: 'Alimentación',
            subRowId: 'sub-1',
            cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
            budgeted: 500000,
            executed: 450000,
            committed: 0,
            available: 50000,
            consumptionPercentage: 90,
            gaugeStatus: BudgetGaugeStatus.WARNING,
          },
        ],
      },
      {
        sectionKey: BudgetMatrixSectionKey.AHORRO_INVERSIONES,
        sectionTitle: 'Ahorro e Inversiones',
        budgeted: 200000,
        executed: 250000,
        committed: 0,
        available: -50000,
        consumptionPercentage: 125,
        gaugeStatus: BudgetGaugeStatus.OVERBUDGET,
        items: [
          {
            accountId: 'acc-sav-1',
            accountCode: '1.2.01',
            accountName: 'Fondo de Emergencia',
            cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
            budgeted: 200000,
            executed: 250000,
            committed: 0,
            available: -50000,
            consumptionPercentage: 125,
            gaugeStatus: BudgetGaugeStatus.OVERBUDGET,
          },
          {
            accountId: 'acc-sav-2',
            accountCode: '1.2.02',
            accountName: 'Rescate de Inversión',
            cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
            budgeted: 100000,
            executed: 50000,
            committed: 0,
            available: 50000,
            consumptionPercentage: 50,
            gaugeStatus: BudgetGaugeStatus.NORMAL,
          },
        ],
      },
      {
        sectionKey: BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
        sectionTitle: 'Deudas y Financiación',
        budgeted: 0,
        executed: 0,
        committed: 0,
        available: 0,
        consumptionPercentage: 0,
        gaugeStatus: BudgetGaugeStatus.NORMAL,
        items: [],
      },
      {
        sectionKey: 'CUSTOM_SECTION',
        sectionTitle: 'Otros Conceptos',
        budgeted: 0,
        executed: 0,
        committed: 0,
        available: 0,
        consumptionPercentage: 0,
        gaugeStatus: BudgetGaugeStatus.NORMAL,
        items: [],
      },
    ],
    categories: [],
    ...overrides,
  };
}

describe('BudgetControlPage', () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  test('shows loading state and then renders executive summary, sections, badges, and flow directions', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue(mockPeriods);
    (api.currencies.list as jest.Mock).mockResolvedValue(mockCurrencies);
    (api.budgets.getControl as jest.Mock).mockResolvedValue(buildControlResponse());

    render(<BudgetControlPage />);

    expect(screen.getByText(/Cargando tablero de control ejecutivo/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Presupuestado Total')).toBeInTheDocument();
    });

    expect(screen.getByText('Superávit')).toBeInTheDocument();
    expect(screen.getByText('Normal (50%)')).toBeInTheDocument();
    expect(screen.getByText('Ejecutado (80%)')).toBeInTheDocument();
    expect(screen.getByText('Alerta (90%)')).toBeInTheDocument();
    expect(screen.getByText('Excedido (125%)')).toBeInTheDocument();

    expect(screen.getByText('Salario Principal')).toBeInTheDocument();
    expect(screen.getByText('Alimentación')).toBeInTheDocument();
    expect(screen.getByText('Fondo de Emergencia')).toBeInTheDocument();
    expect(screen.getByText('Rescate de Inversión')).toBeInTheDocument();
    expect(screen.getByText('(-) Salida')).toBeInTheDocument();
    expect(screen.getByText('(+) Entrada')).toBeInTheDocument();

    // Empty sections render empty table rows (balance and non-balance)
    expect(
      screen.getAllByText(/No hay cuentas presupuestadas en esta sección para este periodo/i),
    ).toHaveLength(2);

    // Period select contains friendly Spanish label + fallback names
    expect(screen.getByRole('option', { name: /AnualEspecial/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /2025-13-extra \(Cerrado\)/i })).toBeInTheDocument();
  });

  test('renders deficit state, warning/overbudget global gauges, income below 75%, and default currency fallback', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue([
      {
        id: 'p-open',
        name: '2020-05',
        startDate: '2020-05-01',
        endDate: '2020-05-31',
        status: 'OPEN',
      },
    ]);
    (api.currencies.list as jest.Mock).mockResolvedValue([]);
    (api.budgets.getControl as jest.Mock).mockResolvedValue(
      buildControlResponse({
        periodId: 'p-open',
        summary: {
          totalBudgeted: 100000,
          totalExecuted: 120000,
          totalCommitted: 0,
          totalAvailable: -20000,
          overallConsumptionPercentage: 120,
          overallGaugeStatus: BudgetGaugeStatus.OVERBUDGET,
        },
        sections: [
          {
            sectionKey: BudgetMatrixSectionKey.INGRESOS,
            sectionTitle: 'Ingresos',
            budgeted: 100000,
            executed: 50000,
            committed: 0,
            available: 50000,
            consumptionPercentage: 50,
            gaugeStatus: BudgetGaugeStatus.WARNING,
            items: [],
          },
          {
            sectionKey: BudgetMatrixSectionKey.FINANCIAMIENTO_AHORRO,
            sectionTitle: 'Financiamiento y Ahorro',
            budgeted: 50000,
            executed: 45000,
            committed: 0,
            available: 5000,
            consumptionPercentage: 90,
            gaugeStatus: BudgetGaugeStatus.WARNING,
            items: [],
          },
        ],
      }),
    );

    render(<BudgetControlPage />);

    await waitFor(() => {
      expect(screen.getByText('Déficit')).toBeInTheDocument();
    });

    expect(screen.getByText('Excedido (120%)')).toBeInTheDocument();
    expect(screen.getByText('Ejecutado (50%)')).toBeInTheDocument();
    expect(screen.getByText('Alerta (90%)')).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Mayo 2020 \(Abierto\)/i })).toBeInTheDocument();
  });

  test('renders empty state when no periods exist', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue([]);
    (api.currencies.list as jest.Mock).mockResolvedValue(null);

    render(<BudgetControlPage />);

    await waitFor(() => {
      expect(screen.getByText(/No hay períodos contables registrados/i)).toBeInTheDocument();
    });

    expect(screen.getByRole('link', { name: /Ir a Períodos Contables/i })).toHaveAttribute(
      'href',
      '/periods',
    );
    expect(screen.getByRole('combobox')).toBeDisabled();
    expect(screen.getByRole('option', { name: /Sin Períodos/i })).toBeInTheDocument();
  });

  test('handles non-array periods response and initial load error gracefully', async () => {
    (api.periods.list as jest.Mock).mockRejectedValue(new Error('Network error'));
    (api.currencies.list as jest.Mock).mockResolvedValue([]);

    render(<BudgetControlPage />);

    await waitFor(() => {
      expect(screen.getByText(/No hay períodos contables registrados/i)).toBeInTheDocument();
    });

    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  test('handles non-array periods value and control fetch error gracefully', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue('invalid');
    (api.currencies.list as jest.Mock).mockResolvedValue([]);

    const { unmount } = render(<BudgetControlPage />);

    await waitFor(() => {
      expect(screen.getByText(/No hay períodos contables registrados/i)).toBeInTheDocument();
    });
    unmount();

    (api.periods.list as jest.Mock).mockResolvedValue([mockPeriods[1]]);
    (api.budgets.getControl as jest.Mock).mockRejectedValue(new Error('Control fetch failed'));

    render(<BudgetControlPage />);

    await waitFor(() => {
      expect(
        screen.getByText(/Seleccione un periodo para visualizar el control de ejecución/i),
      ).toBeInTheDocument();
    });
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  test('opens and closes transfer modal from header and from account row, and refreshes on success', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue(mockPeriods);
    (api.currencies.list as jest.Mock).mockResolvedValue(mockCurrencies);
    (api.budgets.getControl as jest.Mock).mockResolvedValue(buildControlResponse());

    render(<BudgetControlPage />);

    await waitFor(() => {
      expect(screen.getByText('Salario Principal')).toBeInTheDocument();
    });

    // Header button opens modal without initial source account
    fireEvent.click(screen.getByRole('button', { name: /Reasignar Presupuesto Entre Cuentas/i }));
    expect(screen.getByTestId('budget-transfer-modal')).toBeInTheDocument();
    expect(screen.getByTestId('modal-source-id')).toHaveTextContent('none');

    // Close modal
    fireEvent.click(screen.getByRole('button', { name: /Cerrar Modal/i }));
    expect(screen.queryByTestId('budget-transfer-modal')).not.toBeInTheDocument();

    // Row button opens modal pre-selecting that account
    const rowButtons = screen.getAllByTitle('Reasignar disponible de esta cuenta');
    fireEvent.click(rowButtons[0]);
    expect(screen.getByTestId('modal-source-id')).toHaveTextContent('acc-inc-1');

    // Confirm triggers refetch
    const callsBefore = (api.budgets.getControl as jest.Mock).mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Modal/i }));

    await waitFor(() => {
      expect(screen.queryByTestId('budget-transfer-modal')).not.toBeInTheDocument();
      expect((api.budgets.getControl as jest.Mock).mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });

  test('changes period, refreshes data, and disables transfer when period is locked', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue(mockPeriods);
    (api.currencies.list as jest.Mock).mockResolvedValue(mockCurrencies);
    (api.budgets.getControl as jest.Mock)
      .mockResolvedValueOnce(buildControlResponse())
      .mockResolvedValueOnce(
        buildControlResponse({
          periodId: 'p-closed',
          isLocked: true,
          summary: {
            totalBudgeted: 500000,
            totalExecuted: 450000,
            totalCommitted: 0,
            totalAvailable: 50000,
            overallConsumptionPercentage: 90,
            overallGaugeStatus: BudgetGaugeStatus.WARNING,
          },
        }),
      );

    render(<BudgetControlPage />);

    await waitFor(() => {
      expect(screen.getByText('Salario Principal')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'p-closed' } });

    await waitFor(() => {
      expect(api.budgets.getControl).toHaveBeenCalledWith('p-closed');
      expect(screen.getByText(/Periodo Cerrado \(Solo Lectura\)/i)).toBeInTheDocument();
    });

    expect(
      screen.getByRole('button', { name: /Reasignar Presupuesto Entre Cuentas/i }),
    ).toBeDisabled();
    expect(screen.queryAllByTitle('Reasignar disponible de esta cuenta')).toHaveLength(0);

    // Reload button triggers fetch
    fireEvent.click(screen.getByTitle('Recargar datos de control'));
    await waitFor(() => {
      expect(api.budgets.getControl).toHaveBeenCalledTimes(3);
    });
  });
});
