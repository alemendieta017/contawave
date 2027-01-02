'use client';

import React, { useMemo, useState } from 'react';
import {
  addMonthsToPeriod,
  computeCycleDatesForPeriod,
  formatStatementPeriodLabel,
  type CreditCardInstallmentBaseInput,
  type CreditCardInstallmentExtraKnowledge,
  type CreditCardInstallmentRowInput,
  type CreditCardPlanChargeRuleInput,
  type PlanCalculatorMeta,
} from '@sistema-contable/shared';
import type { CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import {
  UnifiedPlanCalculator,
  createEmptyUnifiedPlanState,
  useUnifiedPlanState,
  type UnifiedPlanState,
  type UnifiedStatementOption,
} from '../installment-calculator';
import { getTodayLocalIso } from './credit-card-ui';

export interface CreditCardInstallmentWizardResult {
  description: string;
  purchaseDate: string;
  startInstallmentNumber: number;
  installmentsCount: number;
  firstStatementPeriod: string;
  withInterest: boolean;
  annualRate: number;
  isEstimated: boolean;
  isPreexisting: boolean;
  categoryAccountId?: string | null;
  totalCapital: number;
  chargeRules: CreditCardPlanChargeRuleInput[];
  calculatorMeta: PlanCalculatorMeta;
  installments: CreditCardInstallmentRowInput[];
  wizardMeta?: {
    baseInput: CreditCardInstallmentBaseInput;
    extraKnowledge: CreditCardInstallmentExtraKnowledge;
    annualRate: number;
    installmentAmount: number;
    capitalAmount: number;
    manuallyEdited: boolean;
  };
}

export interface CreditCardInstallmentWizardProps {
  mode: 'PREEXISTING' | 'NEW_PURCHASE';
  currency: CurrencyInfo;
  defaultClosingDay: number;
  defaultDueDay: number;
  openCyclePeriod: string;
  closedOpeningStatement?: {
    period: string;
    closingDate: string;
    dueDate: string;
  } | null;
  accounts?: AccountOption[];
  initialValue?: {
    description?: string;
    purchaseDate?: string;
    remainingCount?: number;
    startInstallmentNumber?: number;
    firstStatementPeriod?: string;
    withInterest?: boolean;
    baseInput?: CreditCardInstallmentBaseInput;
    extraKnowledge?: CreditCardInstallmentExtraKnowledge;
    annualRate?: number;
    installmentAmount?: number;
    capitalAmount?: number;
    editedRows?: Array<{
      installmentNumber: number;
      targetStatementPeriod: string;
      principalAmount: number;
      interestAmount?: number;
      charges?: Record<string, number>;
      manualOverrides?: string[];
    }>;
    chargeRules?: CreditCardPlanChargeRuleInput[];
    calculatorMeta?: PlanCalculatorMeta | null;
    categoryAccountId?: string | null;
  };
  submitLabel?: string;
  onCancel: () => void;
  onConfirm: (result: CreditCardInstallmentWizardResult) => void | Promise<void>;
  submitting?: boolean;
}

export function CreditCardInstallmentWizard({
  mode,
  currency,
  defaultClosingDay,
  defaultDueDay,
  openCyclePeriod,
  closedOpeningStatement,
  accounts = [],
  initialValue,
  submitLabel,
  onCancel,
  onConfirm,
  submitting = false,
}: CreditCardInstallmentWizardProps) {
  const todayIso = getTodayLocalIso();
  const [error, setError] = useState<string | null>(null);

  const statementOptions = useMemo<UnifiedStatementOption[]>(() => {
    const out: UnifiedStatementOption[] = [];
    if (closedOpeningStatement) {
      out.push({
        period: closedOpeningStatement.period,
        label: formatStatementPeriodLabel(closedOpeningStatement.period),
        closingDate: closedOpeningStatement.closingDate,
        dueDate: closedOpeningStatement.dueDate,
        isClosed: true,
      });
    }
    const baseStart = closedOpeningStatement
      ? addMonthsToPeriod(closedOpeningStatement.period, 1)
      : openCyclePeriod;
    for (let i = 0; i < 6; i += 1) {
      const period = addMonthsToPeriod(baseStart, i);
      if (out.some((o) => o.period === period)) continue;
      const dates = computeCycleDatesForPeriod(period, defaultClosingDay, defaultDueDay);
      out.push({
        period,
        label: formatStatementPeriodLabel(period),
        closingDate: dates.closingDate,
        dueDate: dates.dueDate,
        isClosed: false,
      });
    }
    return out;
  }, [closedOpeningStatement, openCyclePeriod, defaultClosingDay, defaultDueDay]);

  const initialPeriod = initialValue?.firstStatementPeriod ?? openCyclePeriod;
  const initialDue =
    statementOptions.find((s) => s.period === initialPeriod)?.dueDate ??
    computeCycleDatesForPeriod(initialPeriod, defaultClosingDay, defaultDueDay).dueDate;

  const initialState = useMemo<UnifiedPlanState>(() => {
    const empty = createEmptyUnifiedPlanState({
      product: 'card',
      firstDue: initialDue,
      eventDate: initialValue?.purchaseDate || todayIso,
      statementPeriod: initialPeriod,
      accountId: initialValue?.categoryAccountId ?? '',
      isNew: mode === 'NEW_PURCHASE',
    });
    if (!initialValue) return empty;
    const hasPmt = Boolean(initialValue.installmentAmount && initialValue.installmentAmount > 0);
    const hasCap = Boolean(initialValue.capitalAmount && initialValue.capitalAmount > 0);
    const hasRate = Boolean(initialValue.annualRate && initialValue.annualRate > 0);
    let initialSolve: 'pmt' | 'capital' | 'rate' = 'pmt';
    if (hasPmt && hasCap) initialSolve = 'rate';
    else if (hasPmt) initialSolve = 'capital';
    const restoredCharges = (initialValue.chargeRules ?? []).map((r) => ({
      id: r.clientKey,
      name: r.name,
      kind: r.kind ?? 'fixed',
      value: r.value ?? 0,
      included: r.included ?? true,
      expenseAccountId: r.expenseAccountId,
    }));
    const restoredOverrides: Record<number, Record<string, number | string>> = {};
    (initialValue.editedRows ?? []).forEach((row, idx) => {
      const ov: Record<string, number | string> = {};
      for (const key of row.manualOverrides ?? []) {
        if (key === 'principal') ov.principal = row.principalAmount;
        else if (key === 'interest') ov.interest = row.interestAmount ?? 0;
        else if (row.charges && row.charges[key] !== undefined) ov[key] = row.charges[key];
      }
      if (Object.keys(ov).length > 0) restoredOverrides[idx] = ov;
    });
    return {
      ...empty,
      name: initialValue.description ?? '',
      count: initialValue.remainingCount ?? empty.count,
      startNumber:
        initialValue.startInstallmentNumber && initialValue.startInstallmentNumber > 1
          ? String(initialValue.startInstallmentNumber)
          : '',
      pmt: initialValue.installmentAmount ?? 0,
      capital: initialValue.capitalAmount ?? 0,
      rate: initialValue.annualRate ?? 0,
      solve: initialValue.calculatorMeta?.solve ?? initialSolve,
      typed: initialValue.calculatorMeta?.typed ?? {
        pmt: hasPmt,
        capital: hasCap,
        rate: hasRate,
      },
      charges: restoredCharges,
      overrides: restoredOverrides,
    };
  }, [initialDue, initialPeriod, initialValue, mode, todayIso]);

  const calc = useUnifiedPlanState({
    product: 'card',
    initialState,
    decimalPlaces: currency.decimalPlaces ?? 0,
  });

  const visibleStatementOptions = useMemo(
    () => (calc.state.isNew ? statementOptions.filter((s) => !s.isClosed) : statementOptions),
    [calc.state.isNew, statementOptions],
  );

  const selectedDueDate =
    statementOptions.find((s) => s.period === calc.state.statementPeriod)?.dueDate ?? initialDue;

  const handlePatch = (partial: Partial<UnifiedPlanState>) => {
    if (partial.isNew === true && !calc.state.isNew) {
      const currentIsClosed = statementOptions.find(
        (s) => s.period === (partial.statementPeriod ?? calc.state.statementPeriod),
      )?.isClosed;
      const firstOpen = statementOptions.find((s) => !s.isClosed);
      if (currentIsClosed && firstOpen) {
        calc.patch({
          ...partial,
          statementPeriod: firstOpen.period,
          firstDue: firstOpen.dueDate,
        });
        return;
      }
    }
    if (partial.statementPeriod) {
      const nextDue = statementOptions.find((s) => s.period === partial.statementPeriod)?.dueDate;
      calc.patch({ ...partial, ...(nextDue ? { firstDue: nextDue } : {}) });
      return;
    }
    if (partial.eventDate && calc.state.isNew) {
      const openOptions = statementOptions.filter((s) => !s.isClosed);
      const matched = openOptions.find((s) => partial.eventDate! <= s.closingDate);
      if (matched) {
        calc.patch({ ...partial, statementPeriod: matched.period, firstDue: matched.dueDate });
        return;
      }
    }
    calc.patch(partial);
  };

  const handleConfirm = async () => {
    setError(null);
    if (!calc.state.name.trim()) {
      setError('Contanos brevemente qué compraste.');
      return;
    }
    if (!calc.computed.plan.ready || calc.computed.rows.length === 0) {
      setError('Completá la cuota o el capital para generar el plan.');
      return;
    }
    if (calc.state.isNew && calc.computed.rows.length < 2) {
      setError('Una compra nueva en cuotas debe tener al menos 2 cuotas.');
      return;
    }
    if (calc.state.isNew && accounts.length > 0 && !calc.state.accountId) {
      setError('Seleccioná la categoría de gasto.');
      return;
    }
    if (calc.computed.rows.some((r) => r.principal <= 0)) {
      setError('El capital de cada cuota debe ser mayor a 0.');
      return;
    }

    const installments: CreditCardInstallmentRowInput[] = calc.computed.rows.map((row, idx) => ({
      installmentNumber: calc.computed.startNumber + idx,
      targetStatementPeriod: addMonthsToPeriod(calc.state.statementPeriod, idx),
      principalAmount: row.principal,
      interestAmount: row.interest,
      charges: { ...row.charges },
      manualOverrides: Object.keys(calc.state.overrides[idx] ?? {}),
    }));

    const chargeRules: CreditCardPlanChargeRuleInput[] = calc.state.charges.map((c, idx) => ({
      clientKey: c.id,
      name: c.name,
      kind: c.kind,
      value: c.value,
      included: c.included,
      expenseAccountId: c.expenseAccountId ?? '',
      sortOrder: idx,
    }));

    const hasInterest = installments.some((r) => (r.interestAmount ?? 0) > 0);
    const totalCapital = calc.computed.summary.capital;

    let extraKnowledge: CreditCardInstallmentExtraKnowledge = 'PMT';
    if (calc.state.typed.pmt && calc.state.typed.capital) {
      extraKnowledge = 'CAPITAL';
    } else if (calc.state.typed.rate) {
      extraKnowledge = 'RATE';
    }

    await onConfirm({
      description: calc.state.name.trim(),
      purchaseDate: calc.state.eventDate || todayIso,
      startInstallmentNumber: calc.computed.startNumber,
      installmentsCount: calc.computed.startNumber + installments.length - 1,
      firstStatementPeriod: calc.state.statementPeriod,
      withInterest: hasInterest,
      annualRate: calc.computed.effectiveRate,
      isEstimated: calc.computed.estimated,
      isPreexisting: !calc.state.isNew,
      categoryAccountId: calc.state.accountId || null,
      totalCapital,
      chargeRules,
      calculatorMeta: calc.computed.calculatorMeta,
      installments,
      wizardMeta: {
        baseInput: calc.state.typed.capital && !calc.state.typed.pmt ? 'CAPITAL' : 'PMT',
        extraKnowledge,
        annualRate: calc.computed.effectiveRate,
        installmentAmount: calc.computed.plan.pmt,
        capitalAmount: totalCapital,
        manuallyEdited: calc.computed.summary.editedCellsCount > 0,
      },
    });
  };

  const extraFields = (
    <div className="space-y-4">
      {calc.state.isNew && (
        <label className="block space-y-1.5">
          <span className="block text-xs font-semibold text-foreground">Fecha de compra</span>
          <input
            type="date"
            aria-label="Fecha de compra"
            className="w-full min-h-11 rounded-lg border border-border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring tabular-nums transition"
            value={calc.state.eventDate}
            onChange={(e) => e.target.value && handlePatch({ eventDate: e.target.value })}
          />
        </label>
      )}
      {calc.state.isNew && accounts.length > 0 && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={calc.state.accountId || undefined}
          onSelect={(a) => calc.patch({ accountId: a.id })}
          filterMode="EXPENSES"
          label="Categoría"
          placeholder="Elegir categoría…"
          baseCurrency={currency}
        />
      )}
    </div>
  );

  return (
    <UnifiedPlanCalculator
      product="card"
      currency={{
        code: currency.code ?? 'PYG',
        symbol: currency.symbol ?? '₲',
        decimalPlaces: currency.decimalPlaces ?? 0,
      }}
      accounts={accounts}
      statements={visibleStatementOptions}
      state={{ ...calc.state, firstDue: selectedDueDate }}
      computed={calc.computed}
      hasUndo={calc.hasUndo}
      isSaving={submitting}
      error={error}
      submitLabel={submitLabel ?? 'Guardar compra'}
      onPatch={handlePatch}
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
      onSubmit={handleConfirm}
      onCancel={onCancel}
      extraFields={extraFields}
    />
  );
}
