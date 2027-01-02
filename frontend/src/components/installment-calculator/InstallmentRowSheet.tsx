'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, RotateCcw } from 'lucide-react';
import {
  getUnifiedRowTotal,
  type PlanChargeRule,
  type UnifiedPlanRow,
} from '@sistema-contable/shared';
import { cn, formatCurrency } from '../../lib/utils';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_INPUT_CLASS,
  CC_MODAL_CARD,
  CC_MODAL_OVERLAY,
} from '../credit-cards/credit-card-ui';
import { MoneyInput } from '../ui/MoneyInput';
import { PlanField } from './PlanControls';
import type { UnifiedPlanCurrency, UnifiedPlanProduct } from './types';

interface InstallmentRowSheetProps {
  product: UnifiedPlanProduct;
  rowIndex: number;
  installmentNumber: number;
  row: UnifiedPlanRow;
  baseRow?: UnifiedPlanRow;
  charges: readonly PlanChargeRule[];
  currency: UnifiedPlanCurrency;
  hasRowOverride: boolean;
  isEdited: (idx: number, key: string) => boolean;
  onSave: (changes: { resetToAuto: boolean; updates: Record<string, number | string> }) => void;
  onCancel: () => void;
}

function buildInitialValues(
  row: UnifiedPlanRow,
  charges: readonly PlanChargeRule[],
): Record<string, number> {
  const out: Record<string, number> = {
    principal: row.principal,
    interest: row.interest,
  };
  for (const c of charges) {
    out[c.id] = row.charges[c.id] ?? 0;
  }
  return out;
}

export function InstallmentRowSheet({
  product,
  rowIndex,
  installmentNumber,
  row,
  baseRow,
  charges,
  currency,
  hasRowOverride,
  isEdited,
  onSave,
  onCancel,
}: InstallmentRowSheetProps) {
  const initialValues = useMemo(() => buildInitialValues(row, charges), [row, charges]);
  const [localValues, setLocalValues] = useState<Record<string, number>>(initialValues);
  const [localDate, setLocalDate] = useState<string>(row.date);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [resetRequested, setResetRequested] = useState(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const previewRow = useMemo<UnifiedPlanRow>(() => {
    const nextCharges: Record<string, number> = {};
    for (const c of charges) {
      nextCharges[c.id] = localValues[c.id] ?? 0;
    }
    return {
      ...row,
      date: localDate,
      principal: localValues.principal ?? 0,
      interest: localValues.interest ?? 0,
      charges: nextCharges,
    };
  }, [charges, localDate, localValues, row]);

  const changedKeys = useMemo(() => {
    const updates: Record<string, number | string> = {};
    if (product === 'loan' && localDate !== row.date) {
      updates.date = localDate;
    }
    for (const key of Object.keys(initialValues)) {
      if (localValues[key] !== initialValues[key]) {
        updates[key] = localValues[key];
      }
    }
    return updates;
  }, [initialValues, localDate, localValues, product, row.date]);

  const hasLocalChanges = Object.keys(changedKeys).length > 0;
  const showAutoButton = (hasRowOverride || hasLocalChanges) && !resetRequested;

  const fields = [
    { key: 'principal', label: 'Capital' },
    { key: 'interest', label: 'Interés' },
    ...charges.map((c) => ({
      key: c.id,
      label: c.name,
    })),
  ];

  const handleResetLocal = () => {
    const target = baseRow ?? row;
    setLocalValues(buildInitialValues(target, charges));
    setLocalDate(target.date);
    setDrafts({});
    setResetRequested(true);
  };

  const handleSave = () => {
    if (resetRequested) {
      onSave({ resetToAuto: true, updates: {} });
      return;
    }
    const updates: Record<string, number | string> = { ...changedKeys };
    for (const [k, raw] of Object.entries(drafts)) {
      if (raw === '' && initialValues[k] !== 0) {
        updates[k] = 0;
      }
    }
    onSave({ resetToAuto: false, updates });
  };

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-label={`Editar cuota #${installmentNumber}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-md')}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <strong className="text-sm font-bold text-foreground tabular-nums">
            Cuota #{installmentNumber}
          </strong>
          <strong className="text-sm font-bold text-foreground tabular-nums">
            {formatCurrency(getUnifiedRowTotal(previewRow, currency.decimalPlaces), currency)}
          </strong>
        </div>

        <div className="max-h-96 space-y-3 overflow-y-auto p-4">
          {product === 'loan' && (
            <PlanField label="Vencimiento">
              <input
                type="date"
                className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                value={localDate}
                onChange={(e) => {
                  if (!e.target.value) return;
                  setResetRequested(false);
                  setLocalDate(e.target.value);
                }}
              />
            </PlanField>
          )}
          {fields.map((field) => {
            const edited =
              !resetRequested &&
              (isEdited(rowIndex, field.key) || changedKeys[field.key] !== undefined);
            return (
              <div key={field.key} className="space-y-1.5">
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                  {field.label}
                  {edited && <Pencil className="h-3 w-3 text-indigo-600 dark:text-indigo-300" />}
                </span>
                <MoneyInput
                  aria-label={`${field.label} cuota ${installmentNumber}`}
                  value={
                    drafts[field.key] !== undefined ? drafts[field.key] : localValues[field.key]
                  }
                  decimalPlaces={currency.decimalPlaces}
                  onFocus={(e) => e.currentTarget.select()}
                  onBlur={() => {
                    if (drafts[field.key] === '') {
                      setResetRequested(false);
                      setLocalValues((prev) => ({ ...prev, [field.key]: 0 }));
                    }
                    setDrafts((prev) => {
                      const next = { ...prev };
                      delete next[field.key];
                      return next;
                    });
                  }}
                  onValueChange={(raw, n) => {
                    setDrafts((prev) => ({ ...prev, [field.key]: raw }));
                    if (raw !== '') {
                      setResetRequested(false);
                      setLocalValues((prev) => ({ ...prev, [field.key]: n ?? 0 }));
                    }
                  }}
                  className={cn(CC_INPUT_CLASS, 'text-right tabular-nums')}
                />
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-border p-3">
          <button type="button" className={cn(CC_BTN_SECONDARY, 'flex-1')} onClick={onCancel}>
            Cancelar
          </button>
          {showAutoButton && (
            <button type="button" className={CC_BTN_SECONDARY} onClick={handleResetLocal}>
              <RotateCcw className="h-4 w-4" /> Automático
            </button>
          )}
          <button type="button" className={cn(CC_BTN_PRIMARY, 'flex-1')} onClick={handleSave}>
            Guardar
          </button>
        </div>
      </div>
    </div>
  );
}
