'use client';

import React from 'react';
import {
  getUnifiedRowTotal,
  type UnifiedPlanResult,
  type UnifiedPlanRow,
  type UnifiedPlanSummary,
} from '@sistema-contable/shared';
import { formatCurrency } from '../../lib/utils';
import type { UnifiedPlanCurrency } from './types';
import { useFlashDelta } from './useUnifiedPlanState';

const MONTHS_ES = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];

function monthLabel(iso: string): string {
  const monthIdx = Number(iso.slice(5, 7)) - 1;
  return `${MONTHS_ES[monthIdx] ?? iso.slice(5, 7)} ${iso.slice(0, 4)}`;
}

interface PlanSummaryCardProps {
  plan: UnifiedPlanResult;
  rows: readonly UnifiedPlanRow[];
  summary: UnifiedPlanSummary;
  currency: UnifiedPlanCurrency;
  estimated: boolean;
  skipDisbursementWarning?: boolean;
}

export function PlanSummaryCard({
  plan,
  rows,
  summary,
  currency,
  estimated,
  skipDisbursementWarning,
}: PlanSummaryCardProps) {
  const capitalDelta = useFlashDelta(summary.capital);
  const money = (v: number) => formatCurrency(v, currency);
  const firstRow = rows[0];
  const lastRow = rows[rows.length - 1];

  return (
    <div className="rounded-xl bg-brand-gradient p-4 text-white shadow-brand-glow">
      {plan.ready && firstRow && lastRow ? (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="text-xs font-bold uppercase tracking-wider text-white/85">
              Capital pendiente{estimated ? ' · estimado' : ''}
            </span>
            {capitalDelta !== 0 && (
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold tabular-nums">
                {capitalDelta > 0 ? '↑' : '↓'} {money(Math.abs(capitalDelta))}
              </span>
            )}
          </div>
          <div className="text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">
            {estimated ? '~ ' : ''}
            {money(summary.capital)}
          </div>
          <div className="mt-1 text-xs text-white/90 tabular-nums">
            Interés {money(summary.interest)}
            {summary.chargesTotal > 0 ? ` · Cargos ${money(summary.chargesTotal)}` : ''} · Total a
            pagar {money(summary.totalPayable)}
          </div>
          <div className="text-xs text-white/90 tabular-nums">
            {rows.length} {rows.length === 1 ? 'pago' : 'pagos'} de{' '}
            {money(getUnifiedRowTotal(firstRow, currency.decimalPlaces))} ·{' '}
            {monthLabel(firstRow.date)} a {monthLabel(lastRow.date)}
          </div>
          {summary.manualCapitalDelta !== 0 && (
            <div className="mt-1 text-xs font-semibold tabular-nums">
              Base {money(plan.capital)} {summary.manualCapitalDelta > 0 ? '+' : '−'} tus ajustes{' '}
              {money(Math.abs(summary.manualCapitalDelta))}
            </div>
          )}
          {skipDisbursementWarning && (
            <p className="mt-2 rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold">
              Sin monto recibido escrito: se guarda el plan estimado sin registrar ingreso en tu
              cuenta.
            </p>
          )}
        </>
      ) : (
        <p className="text-sm font-semibold">
          Ingresá la cuota o el capital para ver el plan de pagos.
        </p>
      )}
      {plan.warning && <p className="mt-2 text-xs font-bold">{plan.warning}</p>}
    </div>
  );
}
