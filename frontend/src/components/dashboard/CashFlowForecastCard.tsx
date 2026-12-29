'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import { DashboardBaseCurrency, DashboardCashFlowPoint } from '@sistema-contable/shared';
import { formatCurrency } from '@/lib/utils';

export interface CashFlowForecastCardProps {
  data: DashboardCashFlowPoint[];
  currency: DashboardBaseCurrency;
}

interface CustomXAxisTickProps {
  x?: number;
  y?: number;
  payload?: { value: string };
  currentLabel?: string;
}

function CustomXAxisTick({ x = 0, y = 0, payload, currentLabel }: CustomXAxisTickProps) {
  const isCurrent = payload?.value === currentLabel;
  return (
    <g transform={`translate(${x},${y})`}>
      <text
        x={0}
        y={0}
        dy={14}
        textAnchor="middle"
        className={
          isCurrent
            ? 'fill-indigo-600 dark:fill-indigo-400 text-2xs font-bold'
            : 'fill-muted-foreground text-2xs font-medium'
        }
      >
        {payload?.value}
      </text>
    </g>
  );
}

function formatCompactAxis(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(Math.round(value));
}

export function CashFlowForecastCard({ data, currency }: CashFlowForecastCardProps) {
  const currentPoint = data.find((point) => point.isCurrent);

  return (
    <section
      aria-label="Flujo de Caja"
      className="rounded-xl bg-card text-card-foreground border border-border p-5 shadow-xs flex flex-col gap-4 min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold tracking-tight text-foreground">Flujo de Caja</h2>
        <div className="flex items-center gap-4">
          <div className="hidden sm:flex items-center gap-3 text-2xs font-medium text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500" aria-hidden="true" />
              <span>Entradas</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-indigo-600" aria-hidden="true" />
              <span>Salidas</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-0.5 rounded-full bg-indigo-400" aria-hidden="true" />
              <span>Saldo acumulado</span>
            </span>
          </div>
          <Link
            href="/reports/cash-flow"
            className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Abrir matriz</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {data.length === 0 ? (
        <div className="h-64 flex flex-col items-center justify-center gap-2 text-center">
          <p className="text-sm font-medium text-muted-foreground">
            Sin datos de flujo para este período.
          </p>
          <Link
            href="/reports/cash-flow"
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            Abrir matriz
          </Link>
        </div>
      ) : (
        <div className="h-64 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="label"
                axisLine={false}
                tickLine={false}
                tick={<CustomXAxisTick currentLabel={currentPoint?.label} />}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickFormatter={formatCompactAxis}
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              />
              <Tooltip
                cursor={{ fill: 'hsl(var(--muted) / 0.4)' }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const point = payload[0].payload as DashboardCashFlowPoint;
                  let pointBadgeLabel = 'Proyectado';
                  if (point.isCurrent) {
                    pointBadgeLabel = 'Mes actual';
                  } else if (point.isActual) {
                    pointBadgeLabel = 'Real';
                  }
                  return (
                    <div className="rounded-xl bg-popover border border-border text-popover-foreground shadow-lg p-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-4">
                        <span className="font-bold">{point.label}</span>
                        <span className="text-3xs font-semibold px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
                          {pointBadgeLabel}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-muted-foreground">Entradas</span>
                        <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(point.inflows, currency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-muted-foreground">Salidas</span>
                        <span className="font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                          {formatCurrency(point.outflows, currency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4 pt-1 border-t border-border">
                        <span className="text-muted-foreground">Saldo acumulado</span>
                        <span className="font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                          {formatCurrency(point.finalCash, currency)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar
                dataKey="inflows"
                radius={[4, 4, 0, 0]}
                maxBarSize={24}
                isAnimationActive={false}
              >
                {data.map((entry) => (
                  <Cell
                    key={`in-${entry.period}`}
                    fill="#10b981"
                    fillOpacity={entry.isActual || entry.isCurrent ? 0.88 : 0.38}
                  />
                ))}
              </Bar>
              <Bar
                dataKey="outflows"
                radius={[4, 4, 0, 0]}
                maxBarSize={24}
                isAnimationActive={false}
              >
                {data.map((entry) => (
                  <Cell
                    key={`out-${entry.period}`}
                    fill="#9333ea"
                    fillOpacity={entry.isActual || entry.isCurrent ? 0.78 : 0.28}
                  />
                ))}
              </Bar>
              <Line
                type="monotone"
                dataKey="finalCash"
                stroke="#c85fe0"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#c85fe0', stroke: '#ffffff', strokeWidth: 2 }}
                activeDot={{ r: 5.5, fill: '#c85fe0', stroke: '#ffffff', strokeWidth: 2 }}
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
