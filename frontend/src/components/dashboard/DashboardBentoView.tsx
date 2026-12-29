'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { DashboardSummaryResponse } from '@sistema-contable/shared';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/services/api';
import { DashboardSkeleton } from './DashboardSkeleton';
import { NetWorthHeroCard } from './NetWorthHeroCard';
import { AvailableCashCard } from './AvailableCashCard';
import { MonthlyResultCard } from './MonthlyResultCard';
import { CashFlowForecastCard } from './CashFlowForecastCard';
import { CategoryDistributionCard } from './CategoryDistributionCard';
import { NetWorthEvolutionCard } from './NetWorthEvolutionCard';
import { BudgetExecutionCard } from './BudgetExecutionCard';
import { UpcomingObligationsCard } from './UpcomingObligationsCard';
import { RecentTransactionsCard } from './RecentTransactionsCard';

const SPANISH_MONTHS = [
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

function getCurrentPeriod(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

function shiftPeriod(period: string, deltaMonths: number): string {
  const [y, m] = period.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatPeriodLabel(period: string): string {
  const [y, m] = period.split('-').map(Number);
  return `${SPANISH_MONTHS[(m || 1) - 1] ?? ''} ${y}`;
}

export default function DashboardBentoView() {
  const { user } = useAuth();
  const currentPeriod = getCurrentPeriod();
  const [period, setPeriod] = useState<string>(currentPeriod);
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  const loadSummary = useCallback(async (targetPeriod: string) => {
    try {
      setLoading(true);
      setError('');
      const response = await api.dashboard.summary(targetPeriod, new Date().getTimezoneOffset());
      setData(response);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'No pudimos cargar el resumen de tu panel.';
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary(period);
  }, [period, loadSummary]);

  const firstName = user?.fullName?.trim().split(/\s+/)[0] ?? '';
  const isCurrentPeriod = period === currentPeriod;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Greeting & Period Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground truncate">
            {firstName ? `Hola, ${firstName}` : 'Resumen general'}
          </h1>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {!isCurrentPeriod && (
            <button
              type="button"
              onClick={() => setPeriod(currentPeriod)}
              className="min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 hover:opacity-90 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Actual
            </button>
          )}

          <div className="inline-flex items-center rounded-lg bg-card border border-border shadow-xs">
            <button
              type="button"
              aria-label="Mes anterior"
              onClick={() => setPeriod((prev) => shiftPeriod(prev, -1))}
              className="min-h-10 min-w-10 flex items-center justify-center rounded-l-lg text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="w-36 px-2 text-center text-xs font-semibold text-foreground whitespace-nowrap tabular-nums">
              {formatPeriodLabel(period)}
            </span>
            <button
              type="button"
              aria-label="Mes siguiente"
              onClick={() => setPeriod((prev) => shiftPeriod(prev, 1))}
              className="min-h-10 min-w-10 flex items-center justify-center rounded-r-lg text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {(() => {
        if (loading && !data) return <DashboardSkeleton />;
        if (error) {
          return (
            <div className="rounded-xl bg-card border border-rose-200 dark:border-rose-900/50 p-6 text-center space-y-3">
              <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">{error}</p>
              <button
                type="button"
                onClick={() => void loadSummary(period)}
                className="inline-flex items-center gap-2 min-h-10 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reintentar</span>
              </button>
            </div>
          );
        }
        if (!data) return null;
        return (
          <div className={loading ? 'space-y-4 opacity-70 transition-opacity' : 'space-y-4'}>
            {/* Row 1: Net Worth Hero, Available Cash, Monthly Result */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <NetWorthHeroCard kpis={data.kpis} currency={data.baseCurrency} />
              <AvailableCashCard
                total={data.kpis.availableCashTotal}
                accounts={data.kpis.availableCashAccounts}
                currency={data.baseCurrency}
              />
              <MonthlyResultCard kpis={data.kpis} currency={data.baseCurrency} />
            </div>

            {/* Row 2: Cash Flow Forecast (8 cols) + Category Distribution (4 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-8 min-w-0">
                <CashFlowForecastCard data={data.cashFlowForecast} currency={data.baseCurrency} />
              </div>
              <div className="lg:col-span-4 min-w-0">
                <CategoryDistributionCard
                  expenses={data.categoryDistribution.expenses}
                  income={data.categoryDistribution.income}
                  currency={data.baseCurrency}
                />
              </div>
            </div>

            {/* Row 3: Net Worth Evolution (7 cols) + Budget Execution (5 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-7 min-w-0">
                <NetWorthEvolutionCard
                  evolution={data.netWorthEvolution}
                  currency={data.baseCurrency}
                />
              </div>
              <div className="lg:col-span-5 min-w-0">
                <BudgetExecutionCard budget={data.budgetControl} currency={data.baseCurrency} />
              </div>
            </div>

            {/* Row 4: Upcoming Obligations (6 cols) + Recent Transactions (6 cols) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6 min-w-0">
                <UpcomingObligationsCard
                  obligations={data.upcomingObligations}
                  currency={data.baseCurrency}
                />
              </div>
              <div className="lg:col-span-6 min-w-0">
                <RecentTransactionsCard
                  transactions={data.recentTransactions}
                  currency={data.baseCurrency}
                />
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
