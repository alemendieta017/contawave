import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import {
  BudgetMatrixResponse,
  BudgetMatrixRow,
  BudgetMatrixSectionKey,
  CashFlowDirection,
} from '@sistema-contable/shared';
import { BudgetMobileView } from '../components/budgets/BudgetMobileView';

let capturedAccountModalProps: {
  isOpen: boolean;
  targetSection?: string | null;
  editRow?: BudgetMatrixRow | null;
  onClose: () => void;
  onSave: (data: {
    account: { id: string; name: string; code: string; type: string };
    label: string;
    direction: CashFlowDirection;
    subRowId?: string | null;
  }) => void;
} | null = null;

jest.mock('../components/budgets/BudgetAccountModal', () => ({
  BudgetAccountModal: (props: typeof capturedAccountModalProps) => {
    capturedAccountModalProps = props;
    if (!props?.isOpen) return null;
    return (
      <div data-testid="mock-budget-account-modal">
        <span>{props.editRow ? 'EDIT_MODE' : 'ADD_MODE'}</span>
        <button
          type="button"
          onClick={() =>
            props.onSave({
              account: {
                id: 'acc-asset-new',
                name: 'Fondo Común',
                code: '1.2.1',
                type:
                  props.targetSection === BudgetMatrixSectionKey.DEUDAS_FINANCIACION
                    ? 'LIABILITY'
                    : 'ASSET',
              },
              label: props.editRow ? 'Etiqueta editada' : 'Nuevo aporte',
              direction: CashFlowDirection.EGRESO_EFECTIVO,
              subRowId: props.editRow?.subRowId || null,
            })
          }
        >
          Confirmar modal mock
        </button>
        <button type="button" onClick={props.onClose}>
          Cerrar modal mock
        </button>
      </div>
    );
  },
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

const baseCurrencyPYG = { code: 'PYG', symbol: '₲', decimalPlaces: 0 };
const usdCurrency = { code: 'USD', symbol: '$', decimalPlaces: 2 };

function buildMatrix(options?: { closed?: boolean; withSections?: boolean }): BudgetMatrixResponse {
  const periods = [
    {
      id: 'p-1',
      name: '2026-09',
      friendlyName: 'Septiembre 2026',
      status: 'OPEN' as const,
      startDate: '2026-09-01',
      endDate: '2026-09-30',
    },
    {
      id: 'p-2',
      name: '2026-10',
      friendlyName: 'Octubre 2026',
      status: options?.closed ? ('CLOSED' as const) : ('OPEN' as const),
      startDate: '2026-10-01',
      endDate: '2026-10-31',
    },
  ];

  const incomeRow: BudgetMatrixRow = {
    accountId: 'acc-inc-1',
    accountCode: '4.1',
    accountName: 'Salario',
    accountType: 'INCOME',
    amounts: { 'p-1': 5000000, 'p-2': 6000000 },
    rowTotal: 11000000,
  };

  const incomeParentRow: BudgetMatrixRow = {
    accountId: 'acc-inc-parent',
    accountCode: '4.0',
    accountName: 'Total Ingresos',
    accountType: 'INCOME',
    isParent: true,
    amounts: { 'p-1': 5000000, 'p-2': 6000000 },
    rowTotal: 11000000,
  };

  const expenseRow: BudgetMatrixRow = {
    accountId: 'acc-exp-1',
    accountCode: '5.1',
    accountName: 'Alquiler',
    accountType: 'EXPENSE',
    amounts: { 'p-1': 1500000, 'p-2': 0 },
    rowTotal: 1500000,
  };

  const assetOutRow: BudgetMatrixRow = {
    accountId: 'acc-ast-1',
    accountCode: '1.2',
    accountName: 'Caja de Ahorro',
    accountType: 'ASSET',
    subRowId: 'sub-1',
    subRowLabel: 'Aporte mensual',
    cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
    amounts: { 'p-1': 500000, 'p-2': 700000 },
    rowTotal: 1200000,
  };

  const assetInRow: BudgetMatrixRow = {
    accountId: 'acc-ast-2',
    accountCode: '1.3',
    accountName: 'CDAs',
    accountType: 'ASSET',
    cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
    amounts: { 'p-1': 0, 'p-2': 200000 },
    rowTotal: 200000,
  };

  const liabOutRow: BudgetMatrixRow = {
    accountId: 'acc-lib-1',
    accountCode: '2.1',
    accountName: 'Préstamo Auto',
    accountType: 'LIABILITY',
    cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
    amounts: { 'p-1': 300000, 'p-2': 400000 },
    rowTotal: 700000,
  };

  const liabInRow: BudgetMatrixRow = {
    accountId: 'acc-lib-2',
    accountCode: '2.2',
    accountName: 'Financiación Extra',
    accountType: 'LIABILITY',
    cashFlowDirection: CashFlowDirection.INGRESO_EFECTIVO,
    amounts: { 'p-1': 0, 'p-2': 100000 },
    rowTotal: 100000,
  };

  const allRows = [
    incomeParentRow,
    incomeRow,
    expenseRow,
    assetOutRow,
    assetInRow,
    liabOutRow,
    liabInRow,
  ];

  if (options?.withSections === false) {
    return {
      periods,
      rows: allRows,
      sections: [],
    };
  }

  return {
    periods,
    rows: allRows,
    sections: [
      {
        sectionKey: BudgetMatrixSectionKey.INGRESOS,
        sectionTitle: 'Ingresos',
        rows: [incomeParentRow, incomeRow],
        sectionTotals: { 'p-1': 5000000, 'p-2': 6000000, total: 11000000 },
      },
      {
        sectionKey: BudgetMatrixSectionKey.GASTOS_VIDA,
        sectionTitle: 'Gastos de Vida',
        rows: [expenseRow],
        sectionTotals: { 'p-1': 1500000, 'p-2': 0, total: 1500000 },
      },
      {
        sectionKey: BudgetMatrixSectionKey.AHORRO_INVERSIONES,
        sectionTitle: 'Ahorros e Inversiones',
        rows: [assetOutRow, assetInRow],
        sectionTotals: { 'p-1': 500000, 'p-2': 900000, total: 1400000 },
      },
      {
        sectionKey: BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
        sectionTitle: 'Deudas y Financiación',
        rows: [liabOutRow, liabInRow],
        sectionTotals: { 'p-1': 300000, 'p-2': 500000, total: 800000 },
      },
    ],
  };
}

describe('BudgetMobileViewCoverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    capturedAccountModalProps = null;
    window.confirm = jest.fn().mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('computes totals from sections including inflows/outflows, skips parent rows, and toggles accordions', () => {
    const matrix = buildMatrix();
    render(
      <BudgetMobileView
        matrixData={matrix}
        activePeriodId="p-2"
        onSelectPeriod={jest.fn()}
        baseCurrency={baseCurrencyPYG}
        onCellChange={jest.fn()}
        onSave={jest.fn()}
        dirtyCells={new Set(['p-2_acc-inc-1'])}
        onAddBalanceRow={jest.fn()}
      />,
    );

    expect(screen.getByText('• Octubre 2026')).toBeInTheDocument();
    expect(screen.getByText('Presupuesto')).toBeInTheDocument();
    expect(screen.getByText('Aporte mensual')).toBeInTheDocument();
    expect(screen.getByText('Caja de Ahorro')).toBeInTheDocument();
    expect(screen.getByText('1 cambio pendiente')).toBeInTheDocument();
    expect(screen.getByText('Ir a Tarjetas →')).toHaveAttribute('href', '/credit-cards');

    // Toggle Ingresos accordion closed and re-open
    const ingresosHeader = screen.getAllByText('Ingresos')[1];
    fireEvent.click(ingresosHeader);
    expect(screen.queryByText('Salario')).not.toBeInTheDocument();
    fireEvent.click(ingresosHeader);
    expect(screen.getByText('Salario')).toBeInTheDocument();
  });

  test('computes fallback totals from rows when sections array is empty and handles negative summaryTotals', () => {
    const matrixNoSections = buildMatrix({ withSections: false });
    const { rerender } = render(
      <BudgetMobileView
        matrixData={matrixNoSections}
        activePeriodId="p-2"
        onSelectPeriod={jest.fn()}
        baseCurrency={usdCurrency}
        onCellChange={jest.fn()}
        onSave={jest.fn()}
        dirtyCells={new Set()}
      />,
    );

    expect(screen.getByText('Salario')).toBeInTheDocument();
    expect(screen.getByText('Alquiler')).toBeInTheDocument();
    expect(screen.getByText('Préstamo Auto')).toBeInTheDocument();

    rerender(
      <BudgetMobileView
        matrixData={{
          ...matrixNoSections,
          periods: [],
          sections: [
            {
              sectionKey: BudgetMatrixSectionKey.INGRESOS,
              sectionTitle: 'Ingresos',
              rows: [],
              sectionTotals: { total: 0 },
            },
          ],
        }}
        activePeriodId=""
        onSelectPeriod={jest.fn()}
        baseCurrency={baseCurrencyPYG}
        onCellChange={jest.fn()}
        onSave={jest.fn()}
        dirtyCells={new Set()}
      />,
    );
    expect(screen.getByText('No hay cuentas en este cuadrante.')).toBeInTheDocument();

    rerender(
      <BudgetMobileView
        matrixData={buildMatrix()}
        summaryTotals={{
          ingresos: 100,
          egresos: 500,
          resultado: -400,
          ahorros: 0,
          deudas: 100,
          margenLibre: -500,
        }}
        activePeriodId="p-2"
        onSelectPeriod={jest.fn()}
        baseCurrency={baseCurrencyPYG}
        onCellChange={jest.fn()}
        onSave={jest.fn()}
        dirtyCells={new Set(['a', 'b'])}
        isSaving={true}
        onDiscard={jest.fn()}
      />,
    );
    expect(screen.getByText('2 cambios pendientes')).toBeInTheDocument();
    expect(screen.getByText('Guardando...')).toBeInTheDocument();
  });

  test('blocks editor when period is CLOSED and skips opening editor on parent rows', () => {
    const matrix = buildMatrix({ closed: true });
    render(
      <BudgetMobileView
        matrixData={matrix}
        activePeriodId="p-2"
        onSelectPeriod={jest.fn()}
        baseCurrency={baseCurrencyPYG}
        onCellChange={jest.fn()}
        onSave={jest.fn()}
        dirtyCells={new Set()}
      />,
    );

    expect(screen.getByText('Cerrado')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Salario'));
    expect(screen.queryByRole('button', { name: /Confirmar Monto/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Total Ingresos'));
    expect(screen.queryByRole('button', { name: /Confirmar Monto/i })).not.toBeInTheDocument();
  });

  test('handles bottom sheet editor: Mes Anterior, Rellenar, Limpiar, Confirmar, X, and backdrop', () => {
    const onCellChange = jest.fn();
    const onOpenAutofill = jest.fn();
    const matrix = buildMatrix();

    render(
      <BudgetMobileView
        matrixData={matrix}
        activePeriodId="p-2"
        onSelectPeriod={jest.fn()}
        baseCurrency={baseCurrencyPYG}
        onCellChange={onCellChange}
        onSave={jest.fn()}
        onOpenAutofill={onOpenAutofill}
        dirtyCells={new Set()}
      />,
    );

    // Open editor for Alquiler (0 in p-2, 1500000 in p-1)
    fireEvent.click(screen.getByText('Alquiler'));
    expect(screen.getByText('Presupuesto para Octubre 2026')).toBeInTheDocument();

    // = Mes Anterior copies 1500000
    fireEvent.click(screen.getByRole('button', { name: '= Mes Anterior' }));
    const input = screen.getByRole('textbox') as HTMLInputElement;
    expect(input.value).toBe('1.500.000');

    // Limpiar resets to 0
    fireEvent.click(screen.getByRole('button', { name: 'Limpiar' }));
    expect(input.value).toBe('0');

    // Change value and confirm
    fireEvent.change(input, { target: { value: '2000000' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Monto/i }));
    expect(onCellChange).toHaveBeenCalledWith('acc-exp-1', 'p-2', 2000000, null);

    // Re-open and test Rellenar button
    fireEvent.click(screen.getByText('Alquiler'));
    fireEvent.click(screen.getByRole('button', { name: /Rellenar/i }));
    expect(onOpenAutofill).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: 'acc-exp-1' }),
    );

    // Re-open and close via backdrop click
    fireEvent.click(screen.getByText('Salario'));
    const backdrop = document.querySelector('.fixed.inset-0.z-50 > div.absolute.inset-0');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop as Element);
    expect(screen.queryByRole('button', { name: /Confirmar Monto/i })).not.toBeInTheDocument();
  });

  test('handles balance row edit/delete, add modal save/close, and sticky save/discard actions', () => {
    const onAddBalanceRow = jest.fn();
    const onEditBalanceRow = jest.fn();
    const onDeleteRow = jest.fn();
    const onSave = jest.fn();
    const onDiscard = jest.fn();
    const matrix = buildMatrix();

    render(
      <BudgetMobileView
        matrixData={matrix}
        activePeriodId="p-1"
        onSelectPeriod={jest.fn()}
        baseCurrency={usdCurrency}
        onCellChange={jest.fn()}
        onSave={onSave}
        onDiscard={onDiscard}
        onAddBalanceRow={onAddBalanceRow}
        onEditBalanceRow={onEditBalanceRow}
        onDeleteRow={onDeleteRow}
        dirtyCells={new Set(['p-1_acc-ast-1_sub-1'])}
      />,
    );

    // Open sticky actions
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }));
    expect(onDiscard).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^Guardar$/i }));
    expect(onSave).toHaveBeenCalled();

    // Open add balance modal for Activo and save
    fireEvent.click(screen.getByRole('button', { name: 'Presupuestar Activo' }));
    expect(screen.getByText('ADD_MODE')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar modal mock' }));
    expect(onAddBalanceRow).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'acc-asset-new', type: 'ASSET' }),
      'Nuevo aporte',
      CashFlowDirection.EGRESO_EFECTIVO,
    );

    // Open add balance modal for Deuda and close it
    fireEvent.click(screen.getByRole('button', { name: 'Presupuestar Deuda' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar modal mock' }));
    expect(screen.queryByTestId('mock-budget-account-modal')).not.toBeInTheDocument();

    // Edit ASSET balance row
    fireEvent.click(screen.getByText('Aporte mensual'));
    // = Mes Anterior when at index 0 does nothing gracefully
    fireEvent.click(screen.getByRole('button', { name: '= Mes Anterior' }));
    fireEvent.click(screen.getByRole('button', { name: /Editar cuenta \/ flujo/i }));
    expect(screen.getByText('EDIT_MODE')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar modal mock' }));
    expect(onEditBalanceRow).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'acc-asset-new' }),
      'Etiqueta editada',
      CashFlowDirection.EGRESO_EFECTIVO,
      'sub-1',
    );

    // Edit LIABILITY row to cover targetSection branch
    fireEvent.click(screen.getByText('Préstamo Auto'));
    fireEvent.click(screen.getByRole('button', { name: /Editar cuenta \/ flujo/i }));
    expect(capturedAccountModalProps?.targetSection).toBe(
      BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar modal mock' }));

    // Delete row: confirm false then confirm true
    fireEvent.click(screen.getByText('Aporte mensual'));
    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: /Eliminar/i }));
    expect(onDeleteRow).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText('Aporte mensual'));
    (window.confirm as jest.Mock).mockReturnValueOnce(true);
    fireEvent.click(screen.getByRole('button', { name: /Eliminar/i }));
    expect(onDeleteRow).toHaveBeenCalledWith('acc-ast-1', 'sub-1');
  });
});
