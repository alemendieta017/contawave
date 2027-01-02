'use client';

import React from 'react';
import { cn } from '../../lib/utils';
import {
  CC_CHIP_ACTIVE,
  CC_CHIP_INACTIVE,
  CC_INPUT_CLASS,
  formatCardDateDayMonth,
  formatCardDateShort,
} from '../credit-cards/credit-card-ui';
import type { UnifiedStatementOption } from './types';

interface StatementPickerProps {
  statements: readonly UnifiedStatementOption[];
  selectedPeriod: string;
  isNew: boolean;
  onChange: (period: string) => void;
}

export function StatementPicker({
  statements,
  selectedPeriod,
  isNew,
  onChange,
}: StatementPickerProps) {
  const quickOptions = statements.slice(0, 2);

  return (
    <div className="space-y-2">
      <span className="block text-xs font-semibold text-foreground">
        ¿En qué extracto entra {isNew ? 'la primera' : 'la próxima'} cuota?
      </span>
      {quickOptions.map((st) => (
        <button
          key={st.period}
          type="button"
          onClick={() => onChange(st.period)}
          className={cn(
            'flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            selectedPeriod === st.period ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
          )}
        >
          <span className="min-w-0">
            <strong>{st.label}</strong> · {st.isClosed ? 'cerró el' : 'cierra el'}{' '}
            {formatCardDateDayMonth(st.closingDate)}
          </span>
          <span className="shrink-0 tabular-nums">pagás {formatCardDateDayMonth(st.dueDate)}</span>
        </button>
      ))}
      {!isNew && (
        <p className="text-xs text-muted-foreground">
          Si ya pagaste el extracto anterior, elegí el siguiente.
        </p>
      )}
      {statements.length > 2 && (
        <select
          aria-label="Otro extracto"
          className={CC_INPUT_CLASS}
          value={selectedPeriod}
          onChange={(e) => onChange(e.target.value)}
        >
          {statements.map((st) => (
            <option key={st.period} value={st.period}>
              {st.label} · pagás el {formatCardDateShort(st.dueDate)}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}
