'use client';

import React, { useState } from 'react';
import { RotateCcw, Undo2 } from 'lucide-react';
import type { PlanChargeRule, PlanLever } from '@sistema-contable/shared';
import { cn } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import { CC_BTN_PRIMARY, CC_BTN_SECONDARY, CC_INPUT_CLASS } from '../credit-cards/credit-card-ui';
import { MoneyInput } from '../ui/MoneyInput';
import { ChargeRulesPanel } from './ChargeRulesPanel';
import { InstallmentRowSheet } from './InstallmentRowSheet';
import { LeverField, PlanField, PlanSegmented, PlanStepper, RateInput } from './PlanControls';
import { PlanScheduleMobileList } from './PlanScheduleMobileList';
import { PlanScheduleTable } from './PlanScheduleTable';
import { PlanSummaryCard } from './PlanSummaryCard';
import { StatementPicker } from './StatementPicker';
import type {
  UnifiedPlanComputed,
  UnifiedPlanCurrency,
  UnifiedPlanProduct,
  UnifiedPlanState,
  UnifiedStatementOption,
} from './types';

interface UnifiedPlanCalculatorProps {
  product: UnifiedPlanProduct;
  mode?: 'create' | 'edit';
  currency: UnifiedPlanCurrency;
  accounts: AccountOption[];
  statements?: readonly UnifiedStatementOption[];
  state: UnifiedPlanState;
  computed: UnifiedPlanComputed;
  hasUndo: boolean;
  isSaving?: boolean;
  error?: string | null;
  submitLabel?: string;
  onPatch: (partial: Partial<UnifiedPlanState>) => void;
  onSetLever: (lever: PlanLever, value: number, empty?: boolean) => void;
  isAuto: (lever: PlanLever) => boolean;
  shownValue: (lever: PlanLever) => number | '';
  onCellChange: (idx: number, key: string, value: number | string) => void;
  onCellRelease: (idx: number, key: string) => void;
  onResetRow: (idx: number) => void;
  onResetAllOverrides: () => void;
  onAddCharge: (charge: PlanChargeRule) => void;
  onRemoveCharge: (chargeId: string) => void;
  onSaveUndoSnapshot: () => void;
  onUndo: () => void;
  isEdited: (idx: number, key: string) => boolean;
  onSubmit: () => void;
  onCancel?: () => void;
  extraFields?: React.ReactNode;
  beforeSubmitContent?: React.ReactNode;
}

function resolveCapitalLabel(isNew: boolean, isLoan: boolean): string {
  if (!isNew) return 'Capital pendiente';
  return isLoan ? 'Monto recibido' : 'Precio de la compra';
}

function resolveSubmitLabel(
  isSaving: boolean,
  submitLabel: string | undefined,
  isLoan: boolean,
): string {
  if (isSaving) return 'Guardando…';
  if (submitLabel) return submitLabel;
  return isLoan ? 'Guardar préstamo' : 'Guardar compra';
}

function formatEditedLabel(editedCellsCount: number): string {
  if (editedCellsCount <= 0) return 'Tocá cualquier celda para ajustarla.';
  const noun = editedCellsCount === 1 ? 'cambio' : 'cambios';
  return `${editedCellsCount} ${noun} a mano`;
}

function shouldShowStatementPicker(
  isLoan: boolean,
  mode: 'create' | 'edit',
  statementsCount: number,
): boolean {
  return !isLoan && mode === 'create' && statementsCount > 0;
}

export function UnifiedPlanCalculator({
  product,
  mode = 'create',
  currency,
  accounts,
  statements = [],
  state,
  computed,
  hasUndo,
  isSaving = false,
  error,
  submitLabel,
  onPatch,
  onSetLever,
  isAuto,
  shownValue,
  onCellChange,
  onCellRelease,
  onResetRow,
  onResetAllOverrides,
  onAddCharge,
  onRemoveCharge,
  onSaveUndoSnapshot,
  onUndo,
  isEdited,
  onSubmit,
  onCancel,
  extraFields,
  beforeSubmitContent,
}: UnifiedPlanCalculatorProps) {
  const [activeTab, setActiveTab] = useState<'data' | 'plan'>('data');
  const [sheetRowIndex, setSheetRowIndex] = useState<number | null>(null);
  const [countDraft, setCountDraft] = useState<string | null>(null);
  const isLoan = product === 'loan';
  const capitalLabel = resolveCapitalLabel(state.isNew, isLoan);
  const showSkipDisbursementWarning =
    isLoan && mode === 'create' && state.isNew && !state.typed.capital;
  const resolvedSubmitLabel = resolveSubmitLabel(isSaving, submitLabel, isLoan);
  const editedSummaryLabel = formatEditedLabel(computed.summary.editedCellsCount);
  const rowHasOverride =
    sheetRowIndex !== null &&
    Boolean(
      state.overrides[sheetRowIndex] && Object.keys(state.overrides[sheetRowIndex]).length > 0,
    );

  const summaryNode = (
    <PlanSummaryCard
      plan={computed.plan}
      rows={computed.rows}
      summary={computed.summary}
      currency={currency}
      estimated={computed.estimated}
      skipDisbursementWarning={showSkipDisbursementWarning}
    />
  );

  const leversNode = (
    <div className="space-y-4">
      {mode === 'create' && (
        <PlanSegmented
          ariaLabel="Situación"
          value={state.isNew ? 'new' : 'old'}
          onChange={(v) => onPatch({ isNew: v === 'new' })}
          options={[
            { id: 'old', label: 'Ya lo estoy pagando' },
            { id: 'new', label: isLoan ? 'Préstamo nuevo' : 'Compra nueva' },
          ]}
        />
      )}

      <PlanField label={isLoan ? 'Nombre del préstamo' : '¿Qué compraste?'}>
        <input
          aria-label={isLoan ? 'Nombre del préstamo' : '¿Qué compraste?'}
          className={CC_INPUT_CLASS}
          value={state.name}
          onChange={(e) => onPatch({ name: e.target.value })}
          placeholder={isLoan ? 'Ej. Préstamo auto' : 'Ej. Heladera'}
        />
      </PlanField>

      <PlanField label={state.isNew ? 'Cantidad de cuotas' : 'Cuotas que te faltan'}>
        <PlanStepper
          decrementLabel="Bajar cuotas"
          incrementLabel="Subir cuotas"
          onStep={(dir) => onPatch({ count: Math.min(240, Math.max(1, state.count + dir)) })}
        >
          <input
            aria-label="Cantidad de cuotas"
            className={cn(CC_INPUT_CLASS, 'text-center font-bold tabular-nums')}
            inputMode="numeric"
            value={countDraft !== null ? countDraft : String(state.count)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={() => {
              if (countDraft !== null) {
                const parsed = Number(countDraft);
                if (Number.isFinite(parsed) && parsed >= 1) {
                  onPatch({ count: Math.min(240, Math.floor(parsed)) });
                }
              }
              setCountDraft(null);
            }}
            onChange={(e) => {
              const raw = e.target.value.replace(/\D/g, '');
              setCountDraft(raw);
              const parsed = Number(raw);
              if (raw !== '' && Number.isFinite(parsed) && parsed >= 1) {
                onPatch({ count: Math.min(240, Math.floor(parsed)) });
              }
            }}
          />
        </PlanStepper>
      </PlanField>

      <LeverField label="Cuota mensual" auto={isAuto('pmt')}>
        {(inputClass) => (
          <MoneyInput
            aria-label="Cuota mensual"
            placeholder="—"
            currencySymbol={currency.symbol}
            decimalPlaces={currency.decimalPlaces}
            value={shownValue('pmt')}
            onFocus={(e) => {
              if (isAuto('pmt') || e.currentTarget.value === '0') e.currentTarget.select();
            }}
            onValueChange={(raw, n) => onSetLever('pmt', n ?? 0, raw === '')}
            className={cn(inputClass, 'pl-9')}
          />
        )}
      </LeverField>

      <LeverField label="Tasa anual (%)" auto={isAuto('rate')}>
        {(inputClass) => (
          <PlanStepper
            decrementLabel="Bajar tasa"
            incrementLabel="Subir tasa"
            onStep={(dir) =>
              onSetLever(
                'rate',
                Math.max(0, Math.round((computed.effectiveRate + dir) * 100) / 100),
              )
            }
          >
            <RateInput
              value={shownValue('rate')}
              auto={isAuto('rate')}
              className={inputClass}
              onChange={(v, empty) => onSetLever('rate', v, empty)}
            />
          </PlanStepper>
        )}
      </LeverField>

      <LeverField label={capitalLabel} auto={isAuto('capital')}>
        {(inputClass) => (
          <MoneyInput
            aria-label={capitalLabel}
            placeholder="—"
            currencySymbol={currency.symbol}
            decimalPlaces={currency.decimalPlaces}
            value={shownValue('capital')}
            onFocus={(e) => {
              if (isAuto('capital') || e.currentTarget.value === '0') e.currentTarget.select();
            }}
            onValueChange={(raw, n) => onSetLever('capital', n ?? 0, raw === '')}
            className={cn(inputClass, 'pl-9')}
          />
        )}
      </LeverField>

      {isLoan && (
        <PlanField label={state.isNew ? 'Primer vencimiento' : 'Próximo vencimiento'}>
          <input
            type="date"
            className={cn(CC_INPUT_CLASS, 'tabular-nums')}
            value={state.firstDue}
            onChange={(e) => e.target.value && onPatch({ firstDue: e.target.value })}
          />
        </PlanField>
      )}
      {shouldShowStatementPicker(isLoan, mode, statements.length) && (
        <StatementPicker
          statements={statements}
          selectedPeriod={state.statementPeriod}
          isNew={state.isNew}
          onChange={(statementPeriod) => onPatch({ statementPeriod })}
        />
      )}

      {extraFields}

      {mode === 'create' && !state.isNew && (
        <PlanField label="Número de la próxima cuota (opcional)">
          <input
            className={CC_INPUT_CLASS}
            inputMode="numeric"
            placeholder="Ej. 7 si ya pagaste 6"
            value={state.startNumber}
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => onPatch({ startNumber: e.target.value.replace(/\D/g, '') })}
          />
        </PlanField>
      )}

      <ChargeRulesPanel
        charges={state.charges}
        accounts={accounts}
        currency={currency}
        onAdd={onAddCharge}
        onRemove={onRemoveCharge}
      />
    </div>
  );

  const planNode = computed.plan.ready && (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="text-muted-foreground">{editedSummaryLabel}</span>
        <span className="flex gap-2">
          {hasUndo && (
            <button type="button" className={CC_BTN_SECONDARY} onClick={onUndo}>
              <Undo2 className="h-4 w-4" /> Deshacer
            </button>
          )}
          {computed.summary.editedCellsCount > 0 && (
            <button type="button" className={CC_BTN_SECONDARY} onClick={onResetAllOverrides}>
              <RotateCcw className="h-4 w-4" /> Todo automático
            </button>
          )}
        </span>
      </div>

      <PlanScheduleTable
        product={product}
        rows={computed.rows}
        charges={state.charges}
        startNumber={computed.startNumber}
        currency={currency}
        isEdited={isEdited}
        onStartEdit={onSaveUndoSnapshot}
        onCellChange={onCellChange}
        onCellRelease={onCellRelease}
      />

      <PlanScheduleMobileList
        rows={computed.rows}
        overrides={state.overrides}
        startNumber={computed.startNumber}
        currency={currency}
        onSelectRow={(idx) => setSheetRowIndex(idx)}
      />
    </div>
  );

  const sheetRow = sheetRowIndex !== null ? computed.rows[sheetRowIndex] : undefined;

  return (
    <div className="space-y-4">
      <div className="sticky top-0 z-20 -mx-1 bg-background px-1 pb-2 lg:hidden">{summaryNode}</div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className={cn('lg:col-span-4 lg:block', activeTab !== 'data' && 'hidden')}>
          {leversNode}
        </div>
        <div
          className={cn(
            'space-y-4 lg:sticky lg:top-0 lg:col-span-8 lg:block',
            activeTab !== 'plan' && 'hidden',
          )}
        >
          <div className="hidden lg:block">{summaryNode}</div>
          {planNode}
        </div>
      </div>

      {beforeSubmitContent}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive"
        >
          {error}
        </div>
      )}

      <div className="sticky bottom-2 z-20 lg:hidden">
        <div className="rounded-xl border border-border bg-card/95 p-1.5 shadow-lg backdrop-blur">
          <PlanSegmented
            ariaLabel="Sección"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { id: 'data', label: 'Datos' },
              { id: 'plan', label: `Plan (${computed.rows.length})` },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {onCancel && (
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className={cn(CC_BTN_SECONDARY, 'w-full sm:w-auto')}
          >
            Cancelar
          </button>
        )}
        <button
          type="button"
          disabled={!computed.plan.ready || isSaving}
          onClick={onSubmit}
          className={cn(CC_BTN_PRIMARY, 'w-full sm:w-auto sm:px-8')}
        >
          {resolvedSubmitLabel}
        </button>
      </div>

      {sheetRowIndex !== null && sheetRow && (
        <InstallmentRowSheet
          product={product}
          rowIndex={sheetRowIndex}
          installmentNumber={computed.startNumber + sheetRowIndex}
          row={sheetRow}
          baseRow={computed.plan.rows[sheetRowIndex]}
          charges={state.charges}
          currency={currency}
          hasRowOverride={rowHasOverride}
          isEdited={isEdited}
          onSave={({ resetToAuto, updates }) => {
            const entries = Object.entries(updates);
            if (resetToAuto) {
              if (rowHasOverride) {
                onSaveUndoSnapshot();
                onResetRow(sheetRowIndex);
              }
            } else if (entries.length > 0) {
              onSaveUndoSnapshot();
              for (const [key, value] of entries) {
                onCellChange(sheetRowIndex, key, value);
              }
            }
            setSheetRowIndex(null);
          }}
          onCancel={() => setSheetRowIndex(null)}
        />
      )}
    </div>
  );
}
