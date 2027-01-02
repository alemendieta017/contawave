'use client';

import React from 'react';
import {
  getUnifiedRowTotal,
  type UnifiedPlanResult,
  type UnifiedPlanRow,
  type UnifiedPlanSummary,
} from '@sistema-contable/shared';
import { cn, formatCurrency } from '../../lib/utils';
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
  const hasCharges = summary.chargesTotal > 0;

  return (
    <div className="rounded-xl bg-brand-gradient p-4 text-white shadow-brand-glow">
      {plan.ready && firstRow && lastRow ? (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-white/80">
                  Capital pendiente
                </span>
                {estimated && (
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-semibold text-white">
                    Estimado
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2">
                <span className="text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">
                  {estimated ? '~ ' : ''}
                  {money(summary.capital)}
                </span>
                {capitalDelta !== 0 && (
                  <span className="rounded-full bg-white/20 px-2 py-0.5 text-xs font-bold tabular-nums">
                    {capitalDelta > 0 ? '↑' : '↓'} {money(Math.abs(capitalDelta))}
                  </span>
                )}
              </div>
            </div>

            <div className="shrink-0 text-right">
              <div className="text-sm font-bold tracking-tight tabular-nums text-white">
                {rows.length} × {money(getUnifiedRowTotal(firstRow, currency.decimalPlaces))}
              </div>
              <div className="text-xs text-white/75 tabular-nums">
                {monthLabel(firstRow.date)} – {monthLabel(lastRow.date)}
              </div>
            </div>
          </div>

          <div
            className={cn(
              'mt-2.5 grid gap-3 border-t border-white/15 pt-2.5',
              hasCharges ? 'grid-cols-3' : 'grid-cols-2',
            )}
          >
            <div>
              <div className="text-xs text-white/75">Total a pagar</div>
              <div className="text-sm font-bold tabular-nums">{money(summary.totalPayable)}</div>
            </div>
            <div>
              <div className="text-xs text-white/75">Interés</div>
              <div className="text-sm font-bold tabular-nums">{money(summary.interest)}</div>
            </div>
            {hasCharges && (
              <div>
                <div className="text-xs text-white/75">Cargos</div>
                <div className="text-sm font-bold tabular-nums">{money(summary.chargesTotal)}</div>
              </div>
            )}
          </div>

          {summary.manualCapitalDelta !== 0 && (
            <div className="mt-2 text-xs font-semibold text-white/90 tabular-nums">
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
