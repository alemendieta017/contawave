import React from 'react';
import Link from 'next/link';
import { ArrowRight, PieChart } from 'lucide-react';
import {
  DashboardBaseCurrency,
  DashboardBudgetControlSummary,
  DashboardBudgetItemStatus,
} from '@sistema-contable/shared';
import { cn, formatCurrency } from '@/lib/utils';

export interface BudgetExecutionCardProps {
  budget: DashboardBudgetControlSummary;
  currency: DashboardBaseCurrency;
}

function getBarColor(status: DashboardBudgetItemStatus, pct: number): string {
  if (status === 'EXCEEDED' || pct > 100) return 'bg-rose-500';
  if (status === 'WARNING' || pct >= 85) return 'bg-amber-500';
  return 'bg-indigo-600 dark:bg-indigo-500';
}

export function BudgetExecutionCard({ budget, currency }: BudgetExecutionCardProps) {
  return (
    <section
      aria-label="Presupuesto"
      className="rounded-xl bg-card text-card-foreground border border-border p-5 shadow-xs flex flex-col gap-4 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold tracking-tight text-foreground">Presupuesto</h2>
        <Link
          href={budget.hasBudget ? '/budgets/control' : '/budgets/matrix'}
          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>{budget.hasBudget ? 'Control' : 'Planificar'}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {!budget.hasBudget ? (
        <div className="flex-1 min-h-44 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-11 h-11 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <PieChart className="w-5 h-5" />
          </div>
          <p className="text-xs text-muted-foreground max-w-xs">
            Aún no tienes un presupuesto cargado para este mes.
          </p>
          <Link
            href="/budgets/matrix"
            className="inline-flex items-center justify-center min-h-10 px-4 py-2 rounded-lg bg-brand-gradient text-white text-xs font-semibold shadow-brand-glow-sm hover:opacity-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Planificar mes
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="space-y-1.5 pb-3 border-b border-border">
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="text-muted-foreground">
                Ejecutado{' '}
                <strong className="font-bold tracking-tight tabular-nums text-foreground">
                  {formatCurrency(budget.totalActual, currency)}
                </strong>{' '}
                de{' '}
                <span className="font-semibold tabular-nums text-foreground">
                  {formatCurrency(budget.totalPlanned, currency)}
                </span>
              </span>
              <span className="font-bold tracking-tight tabular-nums text-foreground shrink-0">
                {budget.executionPercentage.toFixed(0)}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
              <div
                className={cn(
                  'h-full rounded-full transition-all duration-300',
                  (() => {
                    if (budget.executionPercentage > 100) return 'bg-rose-500';
                    if (budget.executionPercentage >= 85) return 'bg-amber-500';
                    return 'bg-indigo-600 dark:bg-indigo-500';
                  })(),
                )}
                style={{ width: `${Math.min(100, Math.max(0, budget.executionPercentage))}%` }}
              />
            </div>
          </div>

          <ul className="space-y-2.5">
            {budget.items.map((item) => {
              const width = Math.min(100, Math.max(0, item.executionPercentage));
              return (
                <li key={`${item.accountId}-${item.accountName}`} className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-foreground font-medium truncate">{item.accountName}</span>
                    <span className="font-bold tracking-tight tabular-nums text-muted-foreground shrink-0">
                      {item.executionPercentage.toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all duration-300',
                        getBarColor(item.status, item.executionPercentage),
                      )}
                      style={{ width: `${width}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
