import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { BudgetMatrixGrid } from '../components/budgets/BudgetMatrixGrid';
import {
  BudgetMatrixResponse,
  BudgetMatrixSectionKey,
  CashFlowDirection,
} from '@sistema-contable/shared';

jest.mock('../components/budgets/BudgetAccountModal', () => ({
  BudgetAccountModal: ({
    isOpen,
    targetSection,
    editRow,
    onClose,
    onSave,
  }: {
    isOpen: boolean;
    targetSection: BudgetMatrixSectionKey | null;
    editRow: { accountId: string; subRowId?: string | null; accountName: string } | null;
    onClose: () => void;
    onSave: (payload: {
      account: { id: string; name: string; code: string; type: string };
      label: string;
      direction: CashFlowDirection;
      subRowId?: string | null;
    }) => void;
  }) => {
    if (!isOpen) return null;
    return (
      <div data-testid="mock-budget-account-modal">
        <span>{editRow ? `Edit:${editRow.accountName}` : `Create:${targetSection}`}</span>
        <button
          type="button"
          onClick={() =>
            onSave({
              account: {
                id: editRow?.accountId || 'acc-new',
                name: editRow?.accountName || 'Nueva Cuenta',
                code: '1.9.99',
                type: 'ASSET',
              },
              label: 'Etiqueta Nueva',
              direction: CashFlowDirection.EGRESO_EFECTIVO,
              subRowId: editRow?.subRowId || null,
            })
          }
        >
          MockSaveModal
        </button>
        <button type="button" onClick={onClose}>
          MockCloseModal
        </button>
      </div>
    );
  },
}));

const fullMatrixData: BudgetMatrixResponse = {
  periods: [
    { id: 'p-closed', name: '2026-07', friendlyName: 'Jul 2026', status: 'CLOSED' },
    { id: 'p-open-1', name: '2026-08', friendlyName: '', status: 'OPEN' },
    { id: 'p-open-2', name: '2026-09', friendlyName: 'Set 2026', status: 'OPEN' },
  ],
  sections: [
    {
      sectionKey: BudgetMatrixSectionKey.INGRESOS,
      sectionTitle: 'Ingresos',
      sectionTotals: { 'p-closed': 5000, 'p-open-1': 5000, 'p-open-2': 5000, total: 15000 },
      rows: [
        {
          accountId: 'acc-ing-parent',
          accountCode: '4.1',
          accountName: 'Total Ingresos',
          accountType: 'INCOME',
          isParent: true,
          subRowId: null,
          subRowLabel: null,
          cashFlowDirection: null,
          amounts: { 'p-closed': 5000, 'p-open-1': 5000, 'p-open-2': 5000 },
          rowTotal: 15000,
        },
        {
          accountId: 'acc-ing-1',
          accountCode: '4.1.01',
          accountName: 'Salario',
          accountType: 'INCOME',
          isParent: false,
          subRowId: null,
          subRowLabel: null,
          cashFlowDirection: null,
          amounts: { 'p-closed': 5000, 'p-open-1': 0, 'p-open-2': 5000 },
          rowTotal: 10000,
        },
      ],
    },
    {
      sectionKey: BudgetMatrixSectionKey.EGRESOS,
      sectionTitle: 'Egresos Base',
      sectionTotals: { 'p-closed': 100, 'p-open-1': 200, 'p-open-2': 300, total: 600 },
      rows: [
        {
          accountId: 'acc-egr-1',
          accountCode: '5.1.01',
          accountName: 'Comida',
          accountType: 'EXPENSE',
          isParent: false,
          subRowId: null,
          subRowLabel: null,
          cashFlowDirection: null,
          amounts: { 'p-closed': 100, 'p-open-1': 200, 'p-open-2': 300 },
          rowTotal: 600,
        },
      ],
    },
    {
      sectionKey: BudgetMatrixSectionKey.AHORRO_INVERSIONES,
      sectionTitle: 'Ahorros',
      sectionTotals: { 'p-closed': 0, 'p-open-1': 1000, 'p-open-2': 1000, total: 2000 },
      rows: [
        {
          accountId: 'acc-asset-p',
          accountCode: '1.2',
          accountName: 'Inversiones Padre',
          accountType: 'ASSET',
          isParent: true,
          subRowId: null,
          subRowLabel: null,
          cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
          amounts: { 'p-closed': 0, 'p-open-1': 1000, 'p-open-2': 1000 },
          rowTotal: 2000,
        },
        {
          accountId: 'acc-asset-1',
          accountCode: '1.2.01',
          accountName: 'Fondo Mutuo',
          accountType: 'ASSET',
          isParent: false,
          subRowId: 'sub-a1',
          subRowLabel: 'Aporte Fondo',
          cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
          amounts: { 'p-closed': 0, 'p-open-1': 1000, 'p-open-2': 1000 },
          rowTotal: 2000,
        },
        {
          accountId: 'acc-asset-2',
          accountCode: '1.2.02',
          accountName: 'CDA Banco',
          accountType: 'ASSET',
          isParent: false,
          subRowId: 'sub-a2',
          subRowLabel: 'Rescate CDA',
          cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
          amounts: { 'p-closed': 0, 'p-open-1': 0, 'p-open-2': 0 },
          rowTotal: 0,
        },
      ],
    },
    {
      sectionKey: BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
      sectionTitle: 'Deudas',
      sectionTotals: { 'p-closed': 0, 'p-open-1': 400, 'p-open-2': 400, total: 800 },
      rows: [
        {
          accountId: 'acc-liab-1',
          accountCode: '2.1.01',
          accountName: 'Préstamo Personal',
          accountType: 'LIABILITY',
          isParent: false,
          subRowId: null,
          subRowLabel: null,
          cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
          amounts: { 'p-closed': 0, 'p-open-1': 400, 'p-open-2': 400 },
          rowTotal: 800,
        },
      ],
    },
    {
      sectionKey: 'OTROS' as BudgetMatrixSectionKey,
      sectionTitle: 'Otros Ajustes',
      sectionTotals: { 'p-closed': 0, 'p-open-1': 0, 'p-open-2': 0, total: 0 },
      rows: [],
    },
  ],
};

describe('BudgetMatrixGrid Coverage', () => {
  const baseProps = {
    matrixData: fullMatrixData,
    baseCurrency: { code: 'USD', symbol: '$', decimalPlaces: 2 },
    onCellChange: jest.fn(),
    onOpenAutofill: jest.fn(),
    onAddBalanceRow: jest.fn(),
    onEditBalanceRow: jest.fn(),
    onDeleteRow: jest.fn(),
    dirtyCells: new Set<string>(['p-open-1_acc-egr-1', 'p-open-1_acc-asset-1_sub-a1']),
  };

  beforeEach(() => {
    jest.clearAllMocks();
    window.confirm = jest.fn().mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('monthly view handles fallback period, empty sections, collapsing, and MoneyInput changes', () => {
    const { rerender } = render(
      <BudgetMatrixGrid
        {...baseProps}
        matrixData={{ periods: fullMatrixData.periods, sections: [] }}
      />,
    );
    expect(screen.queryByText('Ingresos')).not.toBeInTheDocument();

    rerender(<BudgetMatrixGrid {...baseProps} viewMode="monthly" />);

    expect(screen.getByText('Ingresos')).toBeInTheDocument();
    expect(screen.getByText('Egresos')).toBeInTheDocument();
    expect(screen.getByText('Ahorros e Inversiones')).toBeInTheDocument();
    expect(screen.getByText('Deudas y Financiación')).toBeInTheDocument();
    expect(screen.getByText('Otros Ajustes')).toBeInTheDocument();
    expect(screen.getAllByText('1 partida')).toHaveLength(2);
    expect(screen.getByText('2 partidas')).toBeInTheDocument();

    // Collapse and expand section
    fireEvent.click(screen.getByText('Egresos'));
    expect(screen.queryByText('Comida')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Egresos'));
    expect(screen.getByText('Comida')).toBeInTheDocument();

    // Edit input on open period (Salario currently 0)
    const inputs = screen.getAllByRole('textbox');
    fireEvent.change(inputs[0], { target: { value: '1234,50' } });
    expect(baseProps.onCellChange).toHaveBeenCalledWith('acc-ing-1', 'p-open-1', 1234.5, null);

    // Clear non-zero input (Comida currently 200) emits 0
    fireEvent.change(inputs[1], { target: { value: '' } });
    expect(baseProps.onCellChange).toHaveBeenCalledWith('acc-egr-1', 'p-open-1', 0, null);
  });

  test('monthly view handles options menu actions, outside click, direction badge click, and delete cancel/confirm', () => {
    render(<BudgetMatrixGrid {...baseProps} viewMode="monthly" activePeriodId="p-open-2" />);

    // Note: monthly view returns early before rendering BudgetAccountModal, so clicking
    // direction badge or "Presupuestar Activo/Deuda" updates state without mounting the modal.
    const salidaBadges = screen.getAllByTitle('Salida de efectivo');
    fireEvent.click(salidaBadges[1]);
    expect(screen.queryByTestId('mock-budget-account-modal')).not.toBeInTheDocument();

    // Open menu on Salario (non-balance row) -> replicate skips CLOSED period
    const actionBtns = screen.getAllByTitle('Acciones');
    fireEvent.click(actionBtns[0]);
    expect(screen.getByText('Replicar a todo el año')).toBeInTheDocument();
    expect(screen.queryByText('Editar cuenta / naturaleza')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Replicar a todo el año'));
    expect(baseProps.onCellChange).toHaveBeenCalledWith('acc-ing-1', 'p-open-1', 5000, null);
    expect(baseProps.onCellChange).toHaveBeenCalledWith('acc-ing-1', 'p-open-2', 5000, null);
    expect(baseProps.onCellChange).not.toHaveBeenCalledWith(
      'acc-ing-1',
      'p-closed',
      expect.anything(),
      expect.anything(),
    );

    // Open menu -> click autofill
    fireEvent.click(actionBtns[0]);
    fireEvent.click(screen.getByText('Traer del año anterior'));
    expect(baseProps.onOpenAutofill).toHaveBeenCalledTimes(1);

    // Open menu -> click outside closes it
    fireEvent.click(actionBtns[0]);
    expect(screen.getByText('Replicar a todo el año')).toBeInTheDocument();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText('Replicar a todo el año')).not.toBeInTheDocument();

    // Toggle menu closed via same button
    fireEvent.click(actionBtns[0]);
    fireEvent.click(actionBtns[0]);
    expect(screen.queryByText('Replicar a todo el año')).not.toBeInTheDocument();

    // Balance row menu (bottom row positioning on Rescate CDA)
    fireEvent.click(actionBtns[3]);
    expect(screen.getByText('Eliminar partida')).toBeInTheDocument();
    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(screen.getByText('Eliminar partida'));
    expect(baseProps.onDeleteRow).not.toHaveBeenCalled();

    fireEvent.click(actionBtns[3]);
    (window.confirm as jest.Mock).mockReturnValueOnce(true);
    fireEvent.click(screen.getByText('Eliminar partida'));
    expect(baseProps.onDeleteRow).toHaveBeenCalledWith('acc-asset-2', 'sub-a2');

    // Open create buttons exist in balance sections (modal only mounts in matrix view)
    fireEvent.click(screen.getByRole('button', { name: /Presupuestar Activo/i }));
    fireEvent.click(screen.getByRole('button', { name: /Presupuestar Deuda/i }));
    expect(screen.queryByTestId('mock-budget-account-modal')).not.toBeInTheDocument();
  });

  test('monthly view falls back to first period when all periods are closed and handles optional handlers', () => {
    const allClosed: BudgetMatrixResponse = {
      periods: [{ id: 'p-c1', name: '2026-01', friendlyName: 'Enero 2026', status: 'CLOSED' }],
      sections: [
        {
          sectionKey: BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
          sectionTitle: 'Deudas',
          sectionTotals: { 'p-c1': 0, total: 0 },
          rows: [
            {
              accountId: 'acc-d1',
              accountCode: '2.1',
              accountName: 'Deuda Cerrada',
              accountType: 'LIABILITY',
              subRowId: null,
              subRowLabel: null,
              cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
              amounts: { 'p-c1': 0 },
              rowTotal: 0,
            },
          ],
        },
      ],
    };

    render(
      <BudgetMatrixGrid
        matrixData={allClosed}
        onCellChange={jest.fn()}
        dirtyCells={new Set()}
        viewMode="monthly"
      />,
    );

    expect(screen.getByRole('textbox')).toBeDisabled();
    fireEvent.click(screen.getByTitle('Acciones'));
    expect(screen.queryByText('Traer del año anterior')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Eliminar partida'));
  });

  test('matrix view supports inline editing (Enter, Tab, Escape, Blur), closed/parent guards, and options menu', () => {
    render(<BudgetMatrixGrid {...baseProps} viewMode="four_months" activePeriodId="p-open-1" />);

    // Header renders friendlyName fallback and closed lock
    expect(screen.getByText('2026-08')).toBeInTheDocument();
    expect(screen.getByTitle('Cerrado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Tarjetas de Crédito/i })).toBeInTheDocument();

    // Clicking a closed period cell does not open editor
    const salarioRow = screen.getByText('Salario').closest('tr')!;
    const salarioCells = within(salarioRow).getAllByRole('cell');
    fireEvent.click(salarioCells[1]); // p-closed
    expect(within(salarioRow).queryByRole('textbox')).not.toBeInTheDocument();

    // Clicking parent row cell does not open editor
    const parentRow = screen.getAllByText('Total Ingresos')[0].closest('tr')!;
    fireEvent.click(within(parentRow).getAllByRole('cell')[2]);
    expect(within(parentRow).queryByRole('textbox')).not.toBeInTheDocument();

    // Enter commits non-zero value
    fireEvent.click(salarioCells[2]); // p-open-1 (amt = 0)
    const input1 = within(salarioRow).getByRole('textbox');
    fireEvent.change(input1, { target: { value: '250,50' } });
    fireEvent.keyDown(input1, { key: 'Enter' });
    expect(baseProps.onCellChange).toHaveBeenCalledWith('acc-ing-1', 'p-open-1', 250.5, null);

    // Tab commits non-zero initial value
    fireEvent.click(salarioCells[3]); // p-open-2 (amt = 5000)
    const input2 = within(salarioRow).getByRole('textbox');
    fireEvent.change(input2, { target: { value: '6000' } });
    fireEvent.keyDown(input2, { key: 'Tab' });
    expect(baseProps.onCellChange).toHaveBeenCalledWith('acc-ing-1', 'p-open-2', 6000, null);

    // Escape cancels without calling onCellChange
    const callsBeforeEsc = baseProps.onCellChange.mock.calls.length;
    fireEvent.click(salarioCells[2]);
    const input3 = within(salarioRow).getByRole('textbox');
    fireEvent.change(input3, { target: { value: '999' } });
    fireEvent.keyDown(input3, { key: 'Escape' });
    expect(baseProps.onCellChange).toHaveBeenCalledTimes(callsBeforeEsc);

    // Blur commits invalid/empty as 0
    fireEvent.click(salarioCells[3]);
    const input4 = within(salarioRow).getByRole('textbox');
    fireEvent.change(input4, { target: { value: '' } });
    fireEvent.blur(input4);
    expect(baseProps.onCellChange).toHaveBeenCalledWith('acc-ing-1', 'p-open-2', 0, null);

    // Matrix options menu: edit, delete, replicate, autofill
    const optionBtns = screen.getAllByTitle('Opciones de partida');
    fireEvent.click(optionBtns[2]); // Aporte Fondo (balance row)
    fireEvent.click(screen.getByText('Editar cuenta / naturaleza'));
    expect(screen.getByTestId('mock-budget-account-modal')).toHaveTextContent('Edit:Fondo Mutuo');
    fireEvent.click(screen.getByText('MockCloseModal'));

    // Direction badge click in matrix view
    const badges = screen.getAllByTitle('Salida de efectivo');
    fireEvent.click(badges[1]);
    expect(screen.getByTestId('mock-budget-account-modal')).toHaveTextContent('Edit:Fondo Mutuo');
    fireEvent.click(screen.getByText('MockSaveModal'));
    expect(baseProps.onEditBalanceRow).toHaveBeenCalled();

    // Replicate & autofill in matrix view
    fireEvent.click(optionBtns[0]);
    fireEvent.click(screen.getByText('Replicar a todo el año'));
    fireEvent.click(optionBtns[0]);
    fireEvent.click(screen.getByText('Traer del año anterior'));
    expect(baseProps.onOpenAutofill).toHaveBeenCalled();

    // Delete in matrix view (bottom row)
    fireEvent.click(optionBtns[3]);
    fireEvent.click(screen.getByText('Eliminar partida'));
    expect(baseProps.onDeleteRow).toHaveBeenCalledWith('acc-asset-2', 'sub-a2');

    // Presupuestar Activo / Deuda in matrix view with omitted callbacks
    fireEvent.click(screen.getByRole('button', { name: /Presupuestar Activo/i }));
    fireEvent.click(screen.getByText('MockSaveModal'));
    expect(baseProps.onAddBalanceRow).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Presupuestar Deuda/i }));
    fireEvent.click(screen.getByText('MockCloseModal'));
  });

  test('matrix view handles omitted optional modal handlers gracefully', () => {
    render(
      <BudgetMatrixGrid
        matrixData={{
          periods: [{ id: 'p-1', name: '2026-08', friendlyName: 'Ago', status: 'OPEN' }],
          sections: [fullMatrixData.sections![2]],
        }}
        viewMode="annual"
        onCellChange={jest.fn()}
        dirtyCells={new Set()}
      />,
    );

    const badges = screen.getAllByTitle('Salida de efectivo');
    fireEvent.click(badges[1]);
    fireEvent.click(screen.getByText('MockSaveModal'));
    expect(screen.queryByTestId('mock-budget-account-modal')).not.toBeInTheDocument();
  });
});
