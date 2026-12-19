import React from 'react';
import { DashboardBaseCurrency, DashboardKpis } from '@sistema-contable/shared';
import { cn, formatCurrency } from '@/lib/utils';

export interface MonthlyResultCardProps {
  kpis: DashboardKpis;
  currency: DashboardBaseCurrency;
}

export function MonthlyResultCard({ kpis, currency }: MonthlyResultCardProps) {
  const isPositive = kpis.monthlyNetResult >= 0;
  const maxBar = Math.max(kpis.monthlyIncome, kpis.monthlyExpense, 1);
  const incomeWidth = Math.round((kpis.monthlyIncome / maxBar) * 100);
  const expenseWidth = Math.round((kpis.monthlyExpense / maxBar) * 100);

  return (
    <section
      aria-label="Resultado del mes"
      className="rounded-xl bg-card text-card-foreground border border-border p-5 shadow-xs flex flex-col justify-between gap-3 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground">Resultado del mes</span>
        {kpis.profitMarginPercentage !== null && (
          <span
            className={cn(
              'inline-flex items-center px-2.5 py-0.5 rounded-full text-2xs font-bold tracking-tight tabular-nums',
              kpis.profitMarginPercentage >= 0
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
            )}
          >
            Margen {kpis.profitMarginPercentage.toFixed(1)}%
          </span>
        )}
      </div>

      <p
        className={cn(
          'text-2xl sm:text-3xl font-bold tracking-tight tabular-nums truncate',
          isPositive
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-rose-600 dark:text-rose-400',
        )}
      >
        {isPositive && kpis.monthlyNetResult > 0 ? '+' : ''}
        {formatCurrency(kpis.monthlyNetResult, currency)}
      </p>

      <div className="pt-2 border-t border-border space-y-2">
        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Ingresos</span>
            <span className="font-bold tracking-tight tabular-nums text-foreground">
              {formatCurrency(kpis.monthlyIncome, currency)}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${incomeWidth}%` }}
            />
          </div>
        </div>

        <div className="space-y-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-muted-foreground">Gastos</span>
            <span className="font-bold tracking-tight tabular-nums text-foreground">
              {formatCurrency(kpis.monthlyExpense, currency)}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
            <div
              className="h-full rounded-full bg-indigo-600/70 dark:bg-indigo-400/75 transition-all duration-300"
              style={{ width: `${expenseWidth}%` }}
            />
          </div>
        </div>
      </div>
    </section>
  );
}
