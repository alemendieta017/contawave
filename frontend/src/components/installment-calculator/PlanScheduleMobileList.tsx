'use client';

import React from 'react';
import { ChevronRight, Pencil } from 'lucide-react';
import {
  getUnifiedRowTotal,
  type PlanCellOverrideMap,
  type UnifiedPlanRow,
} from '@sistema-contable/shared';
import { formatCurrency } from '../../lib/utils';
import { formatCardDateShort } from '../credit-cards/credit-card-ui';
import type { UnifiedPlanCurrency } from './types';

interface PlanScheduleMobileListProps {
  rows: readonly UnifiedPlanRow[];
  overrides: PlanCellOverrideMap;
  startNumber: number;
  currency: UnifiedPlanCurrency;
  onSelectRow: (idx: number) => void;
}

export function PlanScheduleMobileList({
  rows,
  overrides,
  startNumber,
  currency,
  onSelectRow,
}: PlanScheduleMobileListProps) {
  return (
    <ul className="divide-y divide-border rounded-xl border border-border bg-card md:hidden">
      {rows.map((row, idx) => {
        const hasOverride = Boolean(overrides[idx] && Object.keys(overrides[idx]).length > 0);
        return (
          <li key={`${startNumber + idx}-${row.date}`}>
            <button
              type="button"
              onClick={() => onSelectRow(idx)}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-xs transition hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="flex min-w-0 items-center gap-2">
                <strong className="text-foreground tabular-nums">#{startNumber + idx}</strong>
                <span className="text-muted-foreground tabular-nums">
                  {formatCardDateShort(row.date)}
                </span>
                {hasOverride && (
                  <Pencil
                    className="h-3 w-3 shrink-0 text-indigo-600 dark:text-indigo-300"
                    aria-label="Editada manualmente"
                  />
                )}
              </span>
              <span className="flex shrink-0 items-center gap-1 font-bold text-foreground tabular-nums">
                {formatCurrency(getUnifiedRowTotal(row, currency.decimalPlaces), currency)}
                <ChevronRight className="h-4 w-4 text-muted-foreground" />
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
