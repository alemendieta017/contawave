import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import {
  BudgetMatrixRow,
  BudgetMatrixSectionKey,
  CashFlowDirection,
  RollingBudgetMatrixResponse,
} from '@sistema-contable/shared';
import BudgetMatrixPage from '../app/budgets/matrix/page';
import { api } from '../services/api';

let mockIsMobile = false;

jest.mock('../hooks/useMediaQuery', () => ({
  useIsMobile: () => mockIsMobile,
}));

jest.mock('../services/api', () => ({
  api: {
    currencies: {
      list: jest.fn(),
    },
    budgets: {
      getRollingMatrix: jest.fn(),
      updateBudgetMatrix: jest.fn(),
      deleteBudgetMatrixRow: jest.fn(),
    },
  },
}));

const sampleRow = (overrides: Partial<BudgetMatrixRow>): BudgetMatrixRow => ({
  accountId: 'acc-1',
  accountCode: '4.1',
  accountName: 'Salario',
  accountType: 'INCOME',
  amounts: { 'p-1': 5000000, 'p-2': 5000000 },
  rowTotal: 10000000,
  ...overrides,
});

function buildRollingMatrix(): RollingBudgetMatrixResponse {
  return {
    startPeriod: '2026-09',
    monthsCount: 2,
    periods: [
      {
        id: 'p-1',
        name: '2026-09',
        friendlyName: 'Septiembre 2026',
        status: 'OPEN',
      },
      {
        id: 'p-2',
        name: '2026-10',
        friendlyName: 'Octubre 2026',
        status: 'OPEN',
      },
    ],
    sections: [
      {
        sectionKey: BudgetMatrixSectionKey.INGRESOS,
        sectionTitle: 'Ingresos',
        rows: [
          sampleRow({ accountId: 'acc-inc-parent', isParent: true, accountName: 'Padre Ing' }),
          sampleRow({ accountId: 'acc-inc-1', accountName: 'Salario' }),
        ],
        sectionTotals: { 'p-1': 5000000, 'p-2': 5000000, total: 10000000 },
      },
      {
        sectionKey: BudgetMatrixSectionKey.EGRESOS,
        sectionTitle: 'Egresos',
        rows: [
          sampleRow({
            accountId: 'acc-exp-1',
            accountName: 'Alquiler',
            accountType: 'EXPENSE',
            amounts: { 'p-1': 6000000, 'p-2': 1000000 },
            rowTotal: 7000000,
          }),
        ],
        sectionTotals: { 'p-1': 6000000, 'p-2': 1000000, total: 7000000 },
      },
      {
        sectionKey: BudgetMatrixSectionKey.AHORRO_INVERSIONES,
        sectionTitle: 'Ahorros e Inversiones',
        rows: [
          sampleRow({
            accountId: 'acc-ast-1',
            accountName: 'Ahorro',
            accountType: 'ASSET',
            subRowId: 'sub-1',
            subRowLabel: 'Meta viaje',
            cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
            amounts: { 'p-1': 500000, 'p-2': 500000 },
            rowTotal: 1000000,
          }),
          sampleRow({
            accountId: 'acc-ast-2',
            accountName: 'Rescate',
            accountType: 'ASSET',
            cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
            amounts: { 'p-1': 200000, 'p-2': 0 },
            rowTotal: 200000,
          }),
        ],
        sectionTotals: { 'p-1': 700000, 'p-2': 500000, total: 1200000 },
      },
      {
        sectionKey: BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
        sectionTitle: 'Deudas y Financiación',
        rows: [
          sampleRow({
            accountId: 'acc-lib-1',
            accountName: 'Préstamo',
            accountType: 'LIABILITY',
            cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
            amounts: { 'p-1': 400000, 'p-2': 400000 },
            rowTotal: 800000,
          }),
          sampleRow({
            accountId: 'acc-lib-2',
            accountName: 'Desembolso',
            accountType: 'LIABILITY',
            cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
            amounts: { 'p-1': 100000, 'p-2': 0 },
            rowTotal: 100000,
          }),
        ],
        sectionTotals: { 'p-1': 500000, 'p-2': 400000, total: 900000 },
      },
    ],
    cashFlowForecast: {
      totalInflows: { 'p-1': 5000000, 'p-2': 5000000, total: 10000000 },
      operatingExpenses: { 'p-1': 6000000, 'p-2': 1000000, total: 7000000 },
      operatingSurplus: { 'p-1': -1000000, 'p-2': 4000000, total: 3000000 },
      investmentsAndSavings: { 'p-1': 300000, 'p-2': 500000, total: 800000 },
      debtFinancing: { 'p-1': -300000, 'p-2': -400000, total: -700000 },
      netCashFlow: { 'p-1': -1600000, 'p-2': 3100000, total: 1500000 },
      openingCash: { 'p-1': 0, 'p-2': -1600000 },
      closingCash: { 'p-1': -1600000, 'p-2': 1500000 },
      shortfallAlerts: {
        'p-1': { isNegative: true, shortfall: 1600000 },
        'p-2': { isNegative: false, shortfall: 0 },
      },
    },
  };
}

jest.mock('../components/budgets/BudgetMatrixGrid', () => ({
  BudgetMatrixGrid: (props: {
    matrixData: RollingBudgetMatrixResponse;
    onCellChange: (a: string, p: string, v: number, s?: string | null) => void;
    onOpenAutofill: (row: BudgetMatrixRow) => void;
    onAddBalanceRow: (
      acc: { id: string; name: string; code: string; type: string },
      label: string,
      dir: CashFlowDirection,
    ) => void;
    onEditBalanceRow: (
      acc: { id: string; name: string; code: string; type: string },
      label: string,
      dir: CashFlowDirection,
      subRowId?: string | null,
    ) => void;
    onDeleteRow: (accountId: string, subRowId?: string | null) => void;
  }) => (
    <div data-testid="mock-budget-grid">
      <span>sections:{props.matrixData.sections?.length ?? 0}</span>
      <button type="button" onClick={() => props.onCellChange('acc-inc-1', 'p-1', 7000000, null)}>
        grid-edit-inc
      </button>
      <button type="button" onClick={() => props.onCellChange('acc-ast-1', 'p-1', 800000, 'sub-1')}>
        grid-edit-sub
      </button>
      <button
        type="button"
        onClick={() => props.onOpenAutofill(sampleRow({ accountId: 'acc-inc-1' }))}
      >
        grid-autofill
      </button>
      <button
        type="button"
        onClick={() =>
          props.onAddBalanceRow(
            { id: 'acc-ast-new', name: 'Bonos', code: '1.9', type: 'ASSET' },
            'Aporte Bonos',
            CashFlowDirection.EGRESO_EFECTIVO,
          )
        }
      >
        grid-add-asset
      </button>
      <button
        type="button"
        onClick={() =>
          props.onAddBalanceRow(
            { id: 'acc-lib-new', name: 'Cuota', code: '2.9', type: 'LIABILITY' },
            'Pago Cuota',
            CashFlowDirection.EGRESO_EFECTIVO,
          )
        }
      >
        grid-add-liab
      </button>
      <button
        type="button"
        onClick={() =>
          props.onEditBalanceRow(
            { id: 'acc-ast-1', name: 'Ahorro', code: '1.2', type: 'ASSET' },
            'Meta Editada',
            CashFlowDirection.INGRESO_EFECTIVO,
            'sub-1',
          )
        }
      >
        grid-edit-balance-row
      </button>
      <button type="button" onClick={() => props.onDeleteRow('acc-ast-1', 'sub-1')}>
        grid-delete-row
      </button>
    </div>
  ),
}));

jest.mock('../components/budgets/BudgetMobileView', () => ({
  BudgetMobileView: (props: {
    matrixData: RollingBudgetMatrixResponse;
    onSelectPeriod: (pId: string) => void;
    onOpenAutofill: (row: BudgetMatrixRow) => void;
  }) => (
    <div data-testid="mock-budget-mobile">
      <button type="button" onClick={() => props.onSelectPeriod('p-2')}>
        mobile-select-period
      </button>
      <button
        type="button"
        onClick={() => props.onOpenAutofill(sampleRow({ accountId: 'acc-inc-1' }))}
      >
        mobile-autofill
      </button>
    </div>
  ),
}));

jest.mock('../components/budgets/AutofillModal', () => ({
  AutofillModal: (props: { isOpen: boolean; onClose: () => void; onSuccess: () => void }) =>
    props.isOpen ? (
      <div data-testid="mock-autofill-modal">
        <button type="button" onClick={props.onSuccess}>
          autofill-success
        </button>
        <button type="button" onClick={props.onClose}>
          autofill-close
        </button>
      </div>
    ) : null,
}));

describe('BudgetMatrixPageCoverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockIsMobile = false;
    (api.currencies.list as jest.Mock).mockResolvedValue([
      { id: 'c1', code: 'PYG', symbol: '₲', isBase: true, decimalPlaces: 0 },
    ]);
    (api.budgets.getRollingMatrix as jest.Mock).mockResolvedValue(buildRollingMatrix());
    (api.budgets.updateBudgetMatrix as jest.Mock).mockResolvedValue({});
    (api.budgets.deleteBudgetMatrixRow as jest.Mock).mockResolvedValue({});
    window.alert = jest.fn();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('renders KPI summary, filters categories, navigates periods across view modes', async () => {
    render(<BudgetMatrixPage />);

    await waitFor(() => {
      expect(screen.getByTestId('mock-budget-grid')).toHaveTextContent('sections:4');
    });

    // Category filter checks
    const filterSelect = screen.getByRole('combobox');
    fireEvent.change(filterSelect, { target: { value: 'INGRESOS' } });
    expect(screen.getByTestId('mock-budget-grid')).toHaveTextContent('sections:1');

    fireEvent.change(filterSelect, { target: { value: 'EGRESOS' } });
    expect(screen.getByTestId('mock-budget-grid')).toHaveTextContent('sections:1');

    fireEvent.change(filterSelect, { target: { value: 'AHORRO_INVERSIONES' } });
    expect(screen.getByTestId('mock-budget-grid')).toHaveTextContent('sections:1');

    fireEvent.change(filterSelect, { target: { value: 'DEUDAS_FINANCIACION' } });
    expect(screen.getByTestId('mock-budget-grid')).toHaveTextContent('sections:1');

    fireEvent.change(filterSelect, { target: { value: '' } });
    expect(screen.getByTestId('mock-budget-grid')).toHaveTextContent('sections:4');

    // Navigate prev/next and Actual across modes
    fireEvent.click(screen.getByTitle('Anterior'));
    fireEvent.click(screen.getByTitle('Siguiente'));
    fireEvent.click(screen.getByRole('button', { name: 'Actual' }));

    fireEvent.click(screen.getByRole('button', { name: 'Semestral' }));
    fireEvent.click(screen.getByTitle('Siguiente'));

    fireEvent.click(screen.getByRole('button', { name: 'Anual' }));
    fireEvent.click(screen.getByTitle('Anterior'));

    fireEvent.click(screen.getByRole('button', { name: 'Mensual' }));
    await waitFor(() => {
      expect(api.budgets.getRollingMatrix).toHaveBeenCalledWith(expect.any(String), 1);
    });
  });

  test('handles cell edits, save success/error, discard, beforeunload, and row CRUD', async () => {
    render(<BudgetMatrixPage />);

    await waitFor(() => {
      expect(screen.getByTestId('mock-budget-grid')).toBeInTheDocument();
    });

    // Edit normal row & subRow
    fireEvent.click(screen.getByRole('button', { name: 'grid-edit-inc' }));
    fireEvent.click(screen.getByRole('button', { name: 'grid-edit-sub' }));

    // beforeunload triggers preventDefault when dirty
    const unloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBe(true);

    // Add balance rows (asset & liability) and edit balance row
    fireEvent.click(screen.getByRole('button', { name: 'grid-add-asset' }));
    fireEvent.click(screen.getByRole('button', { name: 'grid-add-liab' }));
    fireEvent.click(screen.getByRole('button', { name: 'grid-edit-balance-row' }));

    // Save error shows modal instead of alert
    (api.budgets.updateBudgetMatrix as jest.Mock).mockRejectedValueOnce(new Error('Fallo red'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar Todo/i }));
    });
    expect(window.alert).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
    expect(screen.getByRole('dialog')).toHaveTextContent(/Error al guardar cambios/);
    expect(screen.getByRole('dialog')).toHaveTextContent(/Fallo red/);

    // Cerrar el modal conserva los cambios pendientes y no muestra éxito
    fireEvent.click(screen.getByTestId('alert-modal-close'));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.queryByText(/¡Guardado con éxito!/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cancelar/i })).toBeInTheDocument();

    // Nuevo intento de guardado vuelve a llamar a la API
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Guardar Todo/i }));
    });
    await waitFor(() => {
      expect(api.budgets.updateBudgetMatrix).toHaveBeenCalledTimes(2);
    });

    // Edit then discard
    fireEvent.click(screen.getByRole('button', { name: 'grid-edit-inc' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }));
    });
    expect(screen.queryByRole('button', { name: /Cancelar/i })).not.toBeInTheDocument();

    // Delete row (success + failure fallback)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'grid-delete-row' }));
    });
    expect(api.budgets.deleteBudgetMatrixRow).toHaveBeenCalledWith('rolling', 'acc-ast-1', 'sub-1');

    (api.budgets.deleteBudgetMatrixRow as jest.Mock).mockRejectedValueOnce(new Error('warn'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'grid-delete-row' }));
    });

    // Autofill modal open/success/close
    fireEvent.click(screen.getByRole('button', { name: 'grid-autofill' }));
    expect(screen.getByTestId('mock-autofill-modal')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'autofill-success' }));
    });
    expect(screen.queryByTestId('mock-autofill-modal')).not.toBeInTheDocument();
  });

  test('renders mobile view, switches to monthly mode, selects period, and handles empty API errors', async () => {
    mockIsMobile = true;
    render(<BudgetMatrixPage />);

    await waitFor(() => {
      expect(screen.getByTestId('mock-budget-mobile')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'mobile-select-period' }));
    await waitFor(() => {
      expect(screen.getByTestId('mock-budget-mobile')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'mobile-autofill' }));
    fireEvent.click(screen.getByRole('button', { name: 'autofill-close' }));
    expect(screen.queryByTestId('mock-autofill-modal')).not.toBeInTheDocument();

    // Also cover null matrixData & loadCurrencies error branch
    (api.currencies.list as jest.Mock).mockRejectedValueOnce(new Error('cur err'));
    (api.budgets.getRollingMatrix as jest.Mock).mockRejectedValueOnce(new Error('mat err'));
    mockIsMobile = false;

    const { unmount } = render(<BudgetMatrixPage />);
    await waitFor(() => {
      expect(screen.getByText('No hay datos presupuestarios disponibles.')).toBeInTheDocument();
    });
    unmount();
  });
});
