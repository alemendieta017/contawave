'use client';

import React from 'react';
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
  charges: readonly PlanChargeRule[];
  currency: UnifiedPlanCurrency;
  hasRowOverride: boolean;
  isEdited: (idx: number, key: string) => boolean;
  onCellChange: (idx: number, key: string, value: number | string) => void;
  onResetRow: (idx: number) => void;
  onClose: () => void;
}

export function InstallmentRowSheet({
  product,
  rowIndex,
  installmentNumber,
  row,
  charges,
  currency,
  hasRowOverride,
  isEdited,
  onCellChange,
  onResetRow,
  onClose,
}: InstallmentRowSheetProps) {
  const [drafts, setDrafts] = React.useState<Record<string, string>>({});
  const fields = [
    { key: 'principal', label: 'Capital', value: row.principal },
    { key: 'interest', label: 'Interés', value: row.interest },
    ...charges.map((c) => ({
      key: c.id,
      label: c.name,
      value: row.charges[c.id] ?? 0,
    })),
  ];

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-label={`Editar cuota #${installmentNumber}`}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-md')}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <strong className="text-sm font-bold text-foreground tabular-nums">
            Cuota #{installmentNumber}
          </strong>
          <strong className="text-sm font-bold text-foreground tabular-nums">
            {formatCurrency(getUnifiedRowTotal(row, currency.decimalPlaces), currency)}
          </strong>
        </div>

        <div className="max-h-96 space-y-3 overflow-y-auto p-4">
          {product === 'loan' && (
            <PlanField label="Vencimiento">
              <input
                type="date"
                className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                value={row.date}
                onChange={(e) => e.target.value && onCellChange(rowIndex, 'date', e.target.value)}
              />
            </PlanField>
          )}
          {fields.map((field) => (
            <div key={field.key} className="space-y-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                {field.label}
                {isEdited(rowIndex, field.key) && (
                  <Pencil className="h-3 w-3 text-indigo-600 dark:text-indigo-300" />
                )}
              </span>
              <MoneyInput
                aria-label={`${field.label} cuota ${installmentNumber}`}
                value={drafts[field.key] !== undefined ? drafts[field.key] : field.value}
                decimalPlaces={currency.decimalPlaces}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={() => {
                  if (drafts[field.key] === '') onCellChange(rowIndex, field.key, 0);
                  setDrafts((prev) => {
                    const next = { ...prev };
                    delete next[field.key];
                    return next;
                  });
                }}
                onValueChange={(raw, n) => {
                  setDrafts((prev) => ({ ...prev, [field.key]: raw }));
                  if (raw !== '') onCellChange(rowIndex, field.key, n ?? 0);
                }}
                className={cn(CC_INPUT_CLASS, 'text-right tabular-nums')}
              />
            </div>
          ))}
        </div>

        <div className="flex gap-2 border-t border-border p-3">
          {hasRowOverride && (
            <button type="button" className={CC_BTN_SECONDARY} onClick={() => onResetRow(rowIndex)}>
              <RotateCcw className="h-4 w-4" /> Automático
            </button>
          )}
          <button type="button" className={cn(CC_BTN_PRIMARY, 'flex-1')} onClick={onClose}>
            Listo
          </button>
        </div>
      </div>
    </div>
  );
}
