'use client';

import React from 'react';
import { Pencil, RotateCcw } from 'lucide-react';
import {
  getUnifiedRowTotal,
  type PlanChargeRule,
  type UnifiedPlanRow,
} from '@sistema-contable/shared';
import { cn, formatCurrency } from '../../lib/utils';
import { formatCardDateShort } from '../credit-cards/credit-card-ui';
import { MoneyInput } from '../ui/MoneyInput';
import type { UnifiedPlanCurrency, UnifiedPlanProduct } from './types';

interface PlanScheduleColumn {
  key: string;
  label: string;
  isCustom: boolean;
  getValue: (row: UnifiedPlanRow) => number;
}

interface PlanScheduleTableProps {
  product: UnifiedPlanProduct;
  rows: readonly UnifiedPlanRow[];
  charges: readonly PlanChargeRule[];
  startNumber: number;
  currency: UnifiedPlanCurrency;
  isEdited: (idx: number, key: string) => boolean;
  onStartEdit?: () => void;
  onCellChange: (idx: number, key: string, value: number | string) => void;
  onCellRelease: (idx: number, key: string) => void;
}

function EditableMoneyCell({
  label,
  value,
  edited,
  decimalPlaces,
  onStartEdit,
  onChange,
  onRelease,
}: {
  label: string;
  value: number;
  edited: boolean;
  decimalPlaces: number;
  onStartEdit?: () => void;
  onChange: (value: number) => void;
  onRelease: () => void;
}) {
  const [draft, setDraft] = React.useState<string | null>(null);
  const snapshotSavedRef = React.useRef(false);
  return (
    <div
      className={cn(
        'ml-auto flex w-fit items-center rounded-lg',
        edited && 'bg-indigo-50 dark:bg-indigo-950/50',
      )}
    >
      <span className="flex w-8 shrink-0 items-center justify-end gap-0.5">
        {edited && (
          <>
            <Pencil
              className="h-2.5 w-2.5 text-indigo-500/80 dark:text-indigo-300/80"
              aria-label="Editada manualmente"
            />
            <button
              type="button"
              onClick={onRelease}
              title="Volver al valor automático"
              aria-label={`Volver al valor automático: ${label}`}
              className="cursor-pointer rounded text-indigo-600 opacity-80 hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-indigo-300"
            >
              <RotateCcw className="h-3 w-3" />
            </button>
          </>
        )}
      </span>
      <MoneyInput
        aria-label={label}
        value={draft !== null ? draft : value}
        decimalPlaces={decimalPlaces}
        onFocus={(e) => {
          snapshotSavedRef.current = false;
          e.currentTarget.select();
        }}
        onBlur={() => {
          if (draft === '') {
            if (!snapshotSavedRef.current) {
              onStartEdit?.();
              snapshotSavedRef.current = true;
            }
            onChange(0);
          }
          snapshotSavedRef.current = false;
          setDraft(null);
        }}
        onValueChange={(raw, n) => {
          if (!snapshotSavedRef.current) {
            onStartEdit?.();
            snapshotSavedRef.current = true;
          }
          setDraft(raw);
          if (raw !== '') onChange(n ?? 0);
        }}
        className={cn(
          'min-h-9 w-24 rounded-lg border border-transparent bg-transparent px-2 text-right text-xs tabular-nums outline-none hover:border-border focus-visible:ring-2 focus-visible:ring-ring',
          edited && 'font-semibold text-indigo-700 dark:text-indigo-300',
        )}
      />
    </div>
  );
}

export function PlanScheduleTable({
  product,
  rows,
  charges,
  startNumber,
  currency,
  isEdited,
  onStartEdit,
  onCellChange,
  onCellRelease,
}: PlanScheduleTableProps) {
  const isLoan = product === 'loan';
  const columns: PlanScheduleColumn[] = [
    { key: 'principal', label: 'Capital', isCustom: false, getValue: (r) => r.principal },
    { key: 'interest', label: 'Interés', isCustom: false, getValue: (r) => r.interest },
    ...charges.map((c) => ({
      key: c.id,
      label: c.name,
      isCustom: true,
      getValue: (r: UnifiedPlanRow) => r.charges[c.id] ?? 0,
    })),
  ];

  return (
    <div className="plan-table-scroll hidden overflow-auto rounded-xl border border-border bg-card md:block">
      <table className="w-full text-xs">
        <thead className="sticky top-0 z-10 bg-card-tint text-muted-foreground">
          <tr>
            <th className="p-2 text-left font-semibold">#</th>
            <th className="p-2 text-left font-semibold">Vence</th>
            {columns.map((col) => (
              <th key={col.key} className="p-2 text-right font-semibold whitespace-nowrap">
                <span className="inline-flex items-center gap-1">
                  {col.isCustom && (
                    <Pencil className="h-3 w-3 opacity-60" aria-label="Cargo agregado" />
                  )}
                  {col.label}
                </span>
              </th>
            ))}
            <th className="sticky right-0 bg-card-tint p-2 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row, idx) => (
            <tr key={`${startNumber + idx}-${row.date}`}>
              <td className="p-2 font-semibold text-foreground tabular-nums">
                #{startNumber + idx}
              </td>
              <td className="p-2">
                {isLoan ? (
                  <input
                    type="date"
                    aria-label={`Vencimiento ${startNumber + idx}`}
                    value={row.date}
                    onChange={(e) => e.target.value && onCellChange(idx, 'date', e.target.value)}
                    className={cn(
                      'w-32 rounded-lg border bg-transparent px-1.5 py-1 tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      isEdited(idx, 'date') ? 'border-indigo-500' : 'border-transparent',
                    )}
                  />
                ) : (
                  <span className="tabular-nums text-foreground">
                    {formatCardDateShort(row.date)}
                  </span>
                )}
              </td>
              {columns.map((col) => (
                <td key={col.key} className="p-1 text-right">
                  <EditableMoneyCell
                    label={`${col.label} cuota ${startNumber + idx}`}
                    value={col.getValue(row)}
                    edited={isEdited(idx, col.key)}
                    decimalPlaces={currency.decimalPlaces}
                    onStartEdit={onStartEdit}
                    onChange={(v) => onCellChange(idx, col.key, v)}
                    onRelease={() => onCellRelease(idx, col.key)}
                  />
                </td>
              ))}
              <td className="sticky right-0 bg-card p-2 text-right font-bold text-foreground tabular-nums whitespace-nowrap">
                {formatCurrency(getUnifiedRowTotal(row, currency.decimalPlaces), currency)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
