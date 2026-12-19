'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  DashboardBaseCurrency,
  NetWorthEvolutionPoint,
  NetWorthEvolutionResponse,
} from '@sistema-contable/shared';
import { cn, formatCurrency } from '@/lib/utils';

export interface NetWorthEvolutionCardProps {
  evolution: NetWorthEvolutionResponse;
  currency: DashboardBaseCurrency;
}

const SHORT_MONTHS_ES = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic',
] as const;

const FULL_MONTHS_ES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
] as const;

export function formatShortPeriodLabel(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return period;
  const year = match[1].slice(-2);
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return period;
  return `${SHORT_MONTHS_ES[monthIdx]} ${year}`;
}

export function formatFullPeriodLabel(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return period;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return period;
  return `${FULL_MONTHS_ES[monthIdx]} ${year}`;
}

function formatCompactAxis(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(Math.round(value));
}

export function NetWorthEvolutionCard({ evolution, currency }: NetWorthEvolutionCardProps) {
  const pct = evolution.changePercentage;
  const isPositive = pct >= 0;
  const history = evolution.history ?? [];

  return (
    <section
      aria-label="Evolución del patrimonio"
      className="rounded-xl bg-card text-card-foreground border border-border p-5 shadow-xs flex flex-col gap-4 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <h2 className="text-base font-bold tracking-tight text-foreground truncate">
            Evolución del patrimonio
          </h2>
          <span
            className={cn(
              'inline-flex items-center px-2 py-0.5 rounded-full text-2xs font-bold tracking-tight tabular-nums shrink-0',
              isPositive
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
            )}
          >
            {isPositive ? '+' : ''}
            {pct.toFixed(1)}%
          </span>
        </div>

        <Link
          href="/reports/balance-sheet"
          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline rounded-md shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>Ver balance</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {history.length === 0 ? (
        <div className="h-52 flex items-center justify-center text-center">
          <p className="text-xs text-muted-foreground">
            Registra movimientos para ver la evolución de tu patrimonio.
          </p>
        </div>
      ) : (
        <div className="h-52 w-full min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={history} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <defs>
                <linearGradient id="dashboardNetWorthFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#9333ea" stopOpacity={0.28} />
                  <stop offset="95%" stopColor="#c85fe0" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
              <XAxis
                dataKey="period"
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={24}
                tickFormatter={formatShortPeriodLabel}
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tickFormatter={formatCompactAxis}
                tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const point = payload[0].payload as NetWorthEvolutionPoint;
                  return (
                    <div className="rounded-xl bg-popover border border-border text-popover-foreground shadow-lg p-3 space-y-1.5 text-xs">
                      <p className="font-bold">{formatFullPeriodLabel(point.period)}</p>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-muted-foreground">Patrimonio neto</span>
                        <span className="font-bold tabular-nums text-indigo-600 dark:text-indigo-400">
                          {formatCurrency(point.netWorth, currency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-muted-foreground">Activos</span>
                        <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(point.assets, currency)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-muted-foreground">Pasivos</span>
                        <span className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                          {formatCurrency(point.liabilities, currency)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="netWorth"
                stroke="#9333ea"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#dashboardNetWorthFill)"
                isAnimationActive={false}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
