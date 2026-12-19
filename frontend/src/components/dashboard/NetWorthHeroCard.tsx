import React from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { DashboardBaseCurrency, DashboardKpis } from '@sistema-contable/shared';
import { formatCurrency } from '@/lib/utils';

export interface NetWorthHeroCardProps {
  kpis: DashboardKpis;
  currency: DashboardBaseCurrency;
}

export function NetWorthHeroCard({ kpis, currency }: NetWorthHeroCardProps) {
  const pct = kpis.netWorthChangePercentage;
  const isPositive = pct >= 0;
  const formattedPct = `${isPositive ? '+' : ''}${pct.toFixed(1)}%`;

  return (
    <section
      aria-label="Patrimonio neto"
      className="relative overflow-hidden rounded-xl bg-brand-gradient text-white p-5 shadow-brand-glow flex flex-col justify-between gap-4 min-w-0"
    >
      <div
        aria-hidden="true"
        className="absolute -right-8 -bottom-8 w-32 h-32 rounded-full bg-white/10 blur-2xl pointer-events-none"
      />

      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-white/85">Patrimonio neto</span>
        <span
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-2xs font-bold tracking-tight tabular-nums bg-white/20 text-white"
          title="Variación interanual"
        >
          {isPositive ? (
            <TrendingUp className="w-3 h-3 shrink-0" />
          ) : (
            <TrendingDown className="w-3 h-3 shrink-0" />
          )}
          <span>{formattedPct}</span>
        </span>
      </div>

      <div className="relative z-10 min-w-0">
        <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums truncate">
          {formatCurrency(kpis.netWorth, currency)}
        </p>
      </div>

      <div className="relative z-10 grid grid-cols-2 gap-3 pt-3 border-t border-white/20">
        <div className="min-w-0">
          <p className="text-2xs font-medium text-white/75">Activos</p>
          <p className="text-sm font-bold tracking-tight tabular-nums truncate">
            {formatCurrency(kpis.totalAssets, currency)}
          </p>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-2xs font-medium text-white/75">Pasivos</p>
          <p className="text-sm font-bold tracking-tight tabular-nums truncate">
            {formatCurrency(kpis.totalLiabilities, currency)}
          </p>
        </div>
      </div>
    </section>
  );
}
