'use client';

import React, { useState } from 'react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';
import { DashboardBaseCurrency, DashboardCategorySlice } from '@sistema-contable/shared';
import { cn, formatCurrency } from '@/lib/utils';

export interface CategoryDistributionCardProps {
  expenses: DashboardCategorySlice[];
  income: DashboardCategorySlice[];
  currency: DashboardBaseCurrency;
}

const SLICE_COLORS = ['#9333ea', '#c85fe0', '#10b981', '#f59e0b', '#3b82f6', '#64748b'] as const;

export function CategoryDistributionCard({
  expenses,
  income,
  currency,
}: CategoryDistributionCardProps) {
  const [mode, setMode] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');
  const activeSlices = mode === 'EXPENSE' ? expenses : income;
  const totalAmount = activeSlices.reduce((sum, item) => sum + item.amount, 0);

  const chartSlices = activeSlices.slice(0, 6);
  const legendSlices = activeSlices.slice(0, 4);

  return (
    <section
      aria-label={mode === 'EXPENSE' ? 'Gastos por categoría' : 'Ingresos por categoría'}
      className="rounded-xl bg-card text-card-foreground border border-border p-5 shadow-xs flex flex-col gap-3 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold tracking-tight text-foreground truncate">
          {mode === 'EXPENSE' ? 'Gastos por categoría' : 'Ingresos por categoría'}
        </h2>
        <div
          role="tablist"
          aria-label="Tipo de categoría"
          className="inline-flex items-center p-0.5 rounded-lg bg-muted/70 border border-border shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'EXPENSE'}
            onClick={() => setMode('EXPENSE')}
            className={cn(
              'px-2.5 py-1 rounded-md text-2xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              mode === 'EXPENSE'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            Gastos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'INCOME'}
            onClick={() => setMode('INCOME')}
            className={cn(
              'px-2.5 py-1 rounded-md text-2xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              mode === 'INCOME'
                ? 'bg-card text-foreground shadow-xs'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            Ingresos
          </button>
        </div>
      </div>

      {activeSlices.length === 0 ? (
        <div className="flex-1 min-h-48 flex items-center justify-center text-center">
          <p className="text-xs text-muted-foreground">
            {mode === 'EXPENSE'
              ? 'No hay gastos registrados en este mes.'
              : 'No hay ingresos registrados en este mes.'}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-3 flex-1 justify-between">
          <div className="relative h-40 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={chartSlices}
                  dataKey="amount"
                  nameKey="accountName"
                  innerRadius="62%"
                  outerRadius="88%"
                  paddingAngle={2}
                  strokeWidth={0}
                  isAnimationActive={false}
                >
                  {chartSlices.map((slice, idx) => (
                    <Cell key={slice.accountId} fill={SLICE_COLORS[idx % SLICE_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const item = payload[0].payload as DashboardCategorySlice;
                    return (
                      <div className="rounded-lg bg-popover border border-border text-popover-foreground shadow-lg px-3 py-2 text-xs">
                        <p className="font-semibold">{item.accountName}</p>
                        <p className="font-bold tabular-nums mt-0.5">
                          {formatCurrency(item.amount, currency)} ({item.percentage.toFixed(1)}%)
                        </p>
                      </div>
                    );
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
              <span className="text-3xs font-medium text-muted-foreground">Total</span>
              <span className="text-sm font-bold tracking-tight tabular-nums text-foreground truncate max-w-full">
                {formatCurrency(totalAmount, currency)}
              </span>
            </div>
          </div>

          <ul className="space-y-1.5">
            {legendSlices.map((slice, idx) => (
              <li key={slice.accountId} className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: SLICE_COLORS[idx % SLICE_COLORS.length] }}
                    aria-hidden="true"
                  />
                  <span className="text-muted-foreground truncate">{slice.accountName}</span>
                </span>
                <span className="font-bold tracking-tight tabular-nums text-foreground shrink-0">
                  {slice.percentage.toFixed(1)}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
