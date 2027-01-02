import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { AccountType } from '@sistema-contable/shared';
import type { AccountOption } from '../types/account';
import {
  RateInput,
  UnifiedPlanCalculator,
  createEmptyUnifiedPlanState,
  useUnifiedPlanState,
} from '../components/installment-calculator';
import { InstallmentRowSheet } from '../components/installment-calculator/InstallmentRowSheet';
import { PlanSummaryCard } from '../components/installment-calculator/PlanSummaryCard';
import { InstallmentPlansTab } from '../components/credit-cards/InstallmentPlansTab';

const PYG = { code: 'PYG', symbol: '₲', decimalPlaces: 0 };

const ACCOUNTS: AccountOption[] = [
  { id: 'exp-1', name: 'Seguros', type: AccountType.EXPENSE },
  { id: 'cash-1', name: 'Banco Principal', type: AccountType.ASSET, isCashOrBank: true },
];

function CalculatorHarness({ product = 'loan' as 'loan' | 'card' }) {
  const initialState = createEmptyUnifiedPlanState({
    product,
    firstDue: '2027-01-10',
    eventDate: '2027-01-01',
    statementPeriod: '2027-01',
  });
  const calc = useUnifiedPlanState({
    product,
    initialState,
    decimalPlaces: 0,
  });

  return (
    <UnifiedPlanCalculator
      product={product}
      currency={PYG}
      accounts={ACCOUNTS}
      state={calc.state}
      computed={calc.computed}
      hasUndo={calc.hasUndo}
      onPatch={calc.patch}
      onSetLever={calc.setLever}
      isAuto={calc.isAuto}
      shownValue={calc.shownValue}
      onCellChange={calc.setCell}
      onCellRelease={calc.releaseCell}
      onResetRow={calc.releaseRow}
      onResetAllOverrides={calc.resetAllOverrides}
      onAddCharge={calc.addCharge}
      onRemoveCharge={calc.removeCharge}
      onSaveUndoSnapshot={calc.saveUndoSnapshot}
      onUndo={calc.undo}
      isEdited={calc.isEdited}
      onSubmit={jest.fn()}
    />
  );
}

describe('UnifiedPlanCalculator', () => {
  it('starts blank with no Auto badges, no invented amounts, and no forbidden copy', () => {
    render(<CalculatorHarness product="loan" />);

    expect(screen.queryByText('Auto')).toBeNull();
    expect(screen.queryByText(/Escribí lo que sepas/i)).toBeNull();
    expect(screen.queryByText(/Cómo funciona/i)).toBeNull();
    expect(screen.queryByRole('button', { name: /Calcular/i })).toBeNull();
    expect(screen.getAllByText(/Ingresá la cuota o el capital/i).length).toBeGreaterThanOrEqual(1);
  });

  it('calculates capital immediately when entering pmt and shows Auto badges', () => {
    render(<CalculatorHarness product="loan" />);

    const pmtInput = screen.getByLabelText('Cuota mensual');
    fireEvent.change(pmtInput, { target: { value: '850000' } });

    expect(screen.getAllByText('Auto').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/estimado/i).length).toBeGreaterThanOrEqual(1);
  });

  it('RateInput normalizes leading zeros and preserves empty draft while editing', () => {
    const onChange = jest.fn();
    render(<RateInput value={0} auto={false} className="" onChange={onChange} />);

    const input = screen.getByLabelText('Tasa anual') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '024' } });
    expect(input.value).toBe('24');
    expect(onChange).toHaveBeenLastCalledWith(24, false);

    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    expect(onChange).toHaveBeenLastCalledWith(0, true);
  });

  it('InstallmentPlansTab exposes a single Agregar compra en cuotas button', () => {
    const onOpen = jest.fn();
    render(
      <InstallmentPlansTab
        card={{
          id: 'card-1',
          name: 'Visa',
          currencyId: 'cur-1',
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
          rateToBase: 1,
          liabilityAccountId: 'liab-1',
          liabilityAccountName: 'Visa',
          defaultClosingDay: 18,
          defaultDueDay: 6,
          creditLimit: 5000000,
          openingDate: '2027-01-01',
          openingTransactionId: null,
          status: 'ACTIVE',
          activePeriod: '2027-01',
          activeStatement: {
            id: null,
            period: '2027-01',
            label: 'Enero 2027',
            closingDate: '2027-01-18',
            dueDate: '2027-02-06',
            nextClosingDate: null,
            nextDueDate: null,
            minimumPayment: null,
            derivedStatus: 'OPEN',
            previousClosingBalance: 0,
            paymentsRealized: 0,
            financedBalance: 0,
            purchasesAndInstallmentsGross: 0,
            refundsAndCredits: 0,
            netPurchasesAndInstallments: 0,
            financialCharges: 0,
            balanceAdjustment: 0,
            totalStatement: 0,
            futureInstallments: 0,
            totalDebt: 0,
            forecastPayable: 0,
            unpostedInstallmentInterest: 0,
            deferredMovedOutAmount: 0,
            closingCharges: [],
            closingChargesTransactionId: null,
            balanceAdjustmentTransactionId: null,
            balanceAdjustmentMeta: null,
            movementsCount: 0,
          },
          totalDebt: 0,
          totalDebtBase: 0,
          availableCredit: 5000000,
          availableCreditBase: 5000000,
          utilizationPct: 0,
          futureInstallments: 0,
          futureInstallmentsBase: 0,
          activeInstallmentPlansCount: 0,
          canArchive: true,
          archiveBlockReason: null,
          canDelete: true,
          deleteBlockReason: null,
          createdAt: '2027-01-01T00:00:00.000Z',
        }}
        plans={[]}
        currency={PYG}
        onOpenNewPurchaseWizard={onOpen}
      />,
    );

    expect(screen.queryByRole('button', { name: /Cuotas ya existentes/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Nueva compra en cuotas/i })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Agregar compra en cuotas/i }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('InstallmentRowSheet keeps local draft until Guardar, discards on Cancelar or Escape, and resets with Automático', () => {
    const onSave = jest.fn();
    const onCancel = jest.fn();
    const baseRow = {
      date: '2027-02-01',
      principal: 500000,
      interest: 50000,
      charges: { seg: 25000 },
    };
    const editedRow = {
      ...baseRow,
      charges: { seg: 40000 },
    };
    const charges = [
      { id: 'seg', name: 'Seguro', kind: 'fixed' as const, value: 25000, included: true },
    ];

    const { rerender } = render(
      <InstallmentRowSheet
        product="loan"
        rowIndex={0}
        installmentNumber={1}
        row={editedRow}
        baseRow={baseRow}
        charges={charges}
        currency={PYG}
        hasRowOverride={true}
        isEdited={(_, key) => key === 'seg'}
        onSave={onSave}
        onCancel={onCancel}
      />,
    );

    const segInput = screen.getByLabelText('Seguro cuota 1');
    fireEvent.change(segInput, { target: { value: '60000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onSave).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(2);

    rerender(
      <InstallmentRowSheet
        product="loan"
        rowIndex={0}
        installmentNumber={1}
        row={editedRow}
        baseRow={baseRow}
        charges={charges}
        currency={PYG}
        hasRowOverride={true}
        isEdited={(_, key) => key === 'seg'}
        onSave={onSave}
        onCancel={onCancel}
      />,
    );
    fireEvent.change(screen.getByLabelText('Seguro cuota 1'), { target: { value: '65000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(onSave).toHaveBeenCalledWith({
      resetToAuto: false,
      updates: { seg: 65000 },
    });

    fireEvent.click(screen.getByRole('button', { name: /Automático/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    expect(onSave).toHaveBeenLastCalledWith({
      resetToAuto: true,
      updates: {},
    });
  });

  it('PlanSummaryCard renders structured hero and 2-col/3-col mini-grid with Cargos when > 0', () => {
    const rows = [
      {
        date: '2027-02-01',
        principal: 300000,
        interest: 0,
        charges: {},
      },
      {
        date: '2027-07-01',
        principal: 300000,
        interest: 0,
        charges: {},
      },
    ];
    const plan = {
      ready: true,
      pmt: 300000,
      capital: 600000,
      rate: 0,
      rows,
      warning: null,
    };
    const { rerender } = render(
      <PlanSummaryCard
        plan={plan}
        rows={rows}
        summary={{
          capital: 600000,
          interest: 0,
          chargesTotal: 0,
          totalPayable: 600000,
          manualCapitalDelta: 0,
          editedCellsCount: 0,
        }}
        currency={PYG}
        estimated={true}
      />,
    );

    expect(screen.getByText('Capital pendiente')).toBeTruthy();
    expect(screen.getByText('Estimado')).toBeTruthy();
    expect(screen.getByText('Total a pagar')).toBeTruthy();
    expect(screen.getByText('Interés')).toBeTruthy();
    expect(screen.queryByText('Cargos')).toBeNull();
    expect(screen.getByText(/feb 2027 – jul 2027/i)).toBeTruthy();

    rerender(
      <PlanSummaryCard
        plan={plan}
        rows={rows}
        summary={{
          capital: 600000,
          interest: 50000,
          chargesTotal: 25000,
          totalPayable: 675000,
          manualCapitalDelta: 0,
          editedCellsCount: 0,
        }}
        currency={PYG}
        estimated={false}
      />,
    );
    expect(screen.queryByText('Estimado')).toBeNull();
    expect(screen.getByText('Cargos')).toBeTruthy();
  });
});
