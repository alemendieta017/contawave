'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { api } from '../../services/api';
import { useIsMobile } from '../../hooks/useMediaQuery';
import { formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import { ForecastMatrixGrid } from './ForecastMatrixGrid';
import { ForecastMobileView } from './ForecastMobileView';
import {
  getSpanishMonthName,
  type AccountForecastItem,
  type ForecastReportType,
  type MonthForecastItem,
} from './forecast-helpers';
import {
  ChevronLeft,
  ChevronRight,
  TrendingUp,
  TrendingDown,
  Wallet,
  Building2,
  ShieldCheck,
  Percent,
  RefreshCw,
} from 'lucide-react';

type ViewMode = 'monthly' | 'four_months' | 'six_months' | 'annual';

const VIEW_MODE_OPTIONS: Array<{ mode: ViewMode; label: string }> = [
  { mode: 'monthly', label: 'Mensual' },
  { mode: 'four_months', label: 'Cuatrimestral' },
  { mode: 'six_months', label: 'Semestral' },
  { mode: 'annual', label: 'Anual' },
];

export interface ForecastReportWorkspaceProps {
  type: ForecastReportType;
}

const VIEW_MODE_MONTH_DELTA: Record<Exclude<ViewMode, 'annual'>, number> = {
  monthly: 1,
  four_months: 4,
  six_months: 6,
};

function shiftYearMonth(yearMonth: string, mode: ViewMode, direction: -1 | 1): string {
  const [year, month] = yearMonth.split('-').map(Number);
  if (mode === 'annual') {
    return `${year + direction}-01`;
  }
  const delta = VIEW_MODE_MONTH_DELTA[mode];
  let newMonth = month + delta * direction;
  let newYear = year;
  if (newMonth <= 0) {
    newMonth += 12;
    newYear -= 1;
  } else if (newMonth > 12) {
    newMonth -= 12;
    newYear += 1;
  }
  return `${newYear}-${String(newMonth).padStart(2, '0')}`;
}

export function ForecastReportWorkspace({ type }: ForecastReportWorkspaceProps) {
  const isMobile = useIsMobile();
  const isCashFlow = type === 'CASH_FLOW';

  const [currencies, setCurrencies] = useState<Array<CurrencyInfo & { isBase?: boolean }>>([]);
  const [currentYearMonth, setCurrentYearMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });

  const [viewMode, setViewMode] = useState<ViewMode>('four_months');
  const [lastDesktopMode, setLastDesktopMode] = useState<ViewMode>('four_months');
  const prevIsMobileRef = useRef(isMobile);

  useEffect(() => {
    if (isMobile) {
      setViewMode('monthly');
    } else if (prevIsMobileRef.current && !isMobile) {
      setViewMode(lastDesktopMode);
    }
    prevIsMobileRef.current = isMobile;
  }, [isMobile, lastDesktopMode]);

  const handleSetViewMode = (mode: ViewMode) => {
    setLastDesktopMode(mode);
    setViewMode(mode);
  };

  const [months, setMonths] = useState<MonthForecastItem[]>([]);
  const [accounts, setAccounts] = useState<AccountForecastItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    async function loadCurrencies() {
      try {
        const curList = await api.currencies.list();
        setCurrencies(curList || []);
      } catch (err) {
        console.error('Error al cargar monedas:', err);
      }
    }
    loadCurrencies();
  }, []);

  const baseCurrency = currencies.find((c) => c.isBase) || {
    code: 'PYG',
    symbol: '₲',
    decimalPlaces: 0,
  };

  const { queryStartPeriod, queryMonths, isRolling } = useMemo(() => {
    const [yearStr] = currentYearMonth.split('-');
    const year = parseInt(yearStr, 10);

    if (viewMode === 'annual' || viewMode === 'monthly') {
      return { queryStartPeriod: `${year}-01`, queryMonths: 12, isRolling: false };
    }
    if (viewMode === 'six_months') {
      return { queryStartPeriod: currentYearMonth, queryMonths: 6, isRolling: true };
    }
    return { queryStartPeriod: currentYearMonth, queryMonths: 4, isRolling: true };
  }, [currentYearMonth, viewMode]);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError('');
    try {
      const params = {
        startPeriod: queryStartPeriod,
        months: queryMonths,
        rolling: isRolling,
      };
      const res = isCashFlow
        ? await api.reports.realVsProjectedCashFlow(params)
        : await api.reports.realVsProjectedIncomeStatement(params);
      setMonths(res.months || []);
      setAccounts(res.accounts || []);
    } catch (err: unknown) {
      const label = isCashFlow ? 'flujo de caja proyectado' : 'resultados proyectados';
      console.error(`Error al cargar ${label}:`, err);
      setError(getErrorMessage(err, `Error al cargar los datos de ${label}.`));
    } finally {
      setIsLoading(false);
    }
  }, [isCashFlow, queryStartPeriod, queryMonths, isRolling]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const displayMonths = useMemo(() => {
    if (viewMode === 'monthly') {
      const matching = months.filter((m) => m.periodName === currentYearMonth);
      if (matching.length > 0) return matching;
      return months.length > 0 ? [months[0]] : [];
    }
    return months;
  }, [months, viewMode, currentYearMonth]);

  const handlePrev = () => setCurrentYearMonth((prev) => shiftYearMonth(prev, viewMode, -1));
  const handleNext = () => setCurrentYearMonth((prev) => shiftYearMonth(prev, viewMode, 1));
  const handleGoToday = () => {
    const now = new Date();
    setCurrentYearMonth(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
  };

  const navigatorLabel = useMemo(() => {
    if (viewMode === 'annual') {
      return currentYearMonth.substring(0, 4);
    }
    if ((viewMode === 'four_months' || viewMode === 'six_months') && months.length >= 2) {
      return `${getSpanishMonthName(months[0].periodName)} — ${getSpanishMonthName(
        months[months.length - 1].periodName,
      )}`;
    }
    return getSpanishMonthName(currentYearMonth);
  }, [viewMode, currentYearMonth, months]);

  const targetMonths = viewMode === 'monthly' ? displayMonths : months;

  const cashFlowSummary = useMemo(() => {
    if (!isCashFlow || targetMonths.length === 0) {
      return { initialCash: 0, totalEntradas: 0, totalSalidas: 0, netFlow: 0, finalCash: 0 };
    }
    const initialCash = targetMonths[0].initialCash || 0;
    const totalEntradas = targetMonths.reduce((acc, m) => acc + (m.totalEntradas || 0), 0);
    const totalSalidas = targetMonths.reduce((acc, m) => acc + Math.abs(m.totalSalidas || 0), 0);
    return {
      initialCash,
      totalEntradas,
      totalSalidas,
      netFlow: totalEntradas - totalSalidas,
      finalCash: targetMonths[targetMonths.length - 1].finalCash || 0,
    };
  }, [isCashFlow, targetMonths]);

  const incomeSummary = useMemo(() => {
    if (isCashFlow || targetMonths.length === 0) {
      return { totalIncome: 0, totalExpense: 0, netProfit: 0, profitMargin: 0 };
    }
    const totalIncome = targetMonths.reduce((acc, m) => acc + (m.income || 0), 0);
    const totalExpense = targetMonths.reduce((acc, m) => acc + Math.abs(m.expense || 0), 0);
    const netProfit = totalIncome - totalExpense;
    return {
      totalIncome,
      totalExpense,
      netProfit,
      profitMargin: totalIncome > 0 ? (netProfit / totalIncome) * 100 : 0,
    };
  }, [isCashFlow, targetMonths]);

  const loadingLabel = isCashFlow
    ? 'Generando caja proyectada...'
    : 'Generando resultados proyectados...';

  const renderMainContent = () => {
    if (isLoading) {
      return (
        <div className="flex items-center justify-center h-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl">
          <div className="flex flex-col items-center space-y-2">
            <RefreshCw className="w-6 h-6 text-indigo-500 animate-spin" />
            <span className="text-xs font-semibold text-slate-400">{loadingLabel}</span>
          </div>
        </div>
      );
    }
    if (isMobile) {
      return (
        <ForecastMobileView
          type={type}
          months={months}
          accounts={accounts}
          activePeriodName={currentYearMonth}
          baseCurrency={baseCurrency}
        />
      );
    }
    return (
      <ForecastMatrixGrid
        type={type}
        months={displayMonths}
        accounts={accounts}
        baseCurrency={baseCurrency}
      />
    );
  };

  return (
    <div className="flex flex-col h-full w-full p-2 sm:p-4 space-y-3 font-sans overflow-hidden">
      {/* 1. Header Navigation & Mode Bar */}
      <div className="flex items-center justify-between gap-1.5 sm:gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-2.5 sm:px-4 py-2 rounded-2xl shadow-xs shrink-0 flex-nowrap w-full">
        {/* Temporal Navigator */}
        <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
          <div className="flex items-center bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-0.5 sm:p-1">
            <button
              type="button"
              onClick={handlePrev}
              className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>

            <span className="px-1.5 sm:px-3 text-xs font-bold text-slate-900 dark:text-slate-100 tracking-tight select-none truncate text-center min-w-20 sm:min-w-32">
              {navigatorLabel}
            </span>

            <button
              type="button"
              onClick={handleNext}
              className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              title="Siguiente"
            >
              <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleGoToday}
            className="px-2 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 transition-colors cursor-pointer shrink-0"
          >
            Actual
          </button>
        </div>

        {/* View Mode Switcher (Desktop Only) */}
        {!isMobile && (
          <div className="flex items-center bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl p-1 space-x-1 shrink-0">
            {VIEW_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.mode}
                type="button"
                onClick={() => handleSetViewMode(opt.mode)}
                className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  viewMode === opt.mode
                    ? 'bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 2. Hero Summary Bar (Desktop Only) */}
      {!isMobile && isCashFlow && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 shrink-0">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>Saldo Inicial</span>
              <Building2 className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100 mt-1 truncate tabular-nums">
              {formatCurrency(cashFlowSummary.initialCash, baseCurrency)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>Entradas Totales</span>
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <p className="text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400 mt-1 truncate tabular-nums">
              {formatCurrency(cashFlowSummary.totalEntradas, baseCurrency)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>Salidas Totales</span>
              <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
            </div>
            <p className="text-sm sm:text-base font-bold text-rose-600 dark:text-rose-400 mt-1 truncate tabular-nums">
              {formatCurrency(Math.abs(cashFlowSummary.totalSalidas), baseCurrency)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>Flujo Neto</span>
              <Wallet className="w-3.5 h-3.5 text-indigo-500" />
            </div>
            <p
              className={`text-sm sm:text-base font-bold mt-1 truncate tabular-nums ${
                cashFlowSummary.netFlow >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {cashFlowSummary.netFlow > 0 ? '+' : ''}
              {formatCurrency(cashFlowSummary.netFlow, baseCurrency)}
            </p>
          </div>

          <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-900/60 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
              <span>Saldo Final Proyectado</span>
              <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <p
              className={`text-sm sm:text-base font-bold mt-1 truncate tabular-nums ${
                cashFlowSummary.finalCash >= 0
                  ? 'text-indigo-950 dark:text-indigo-100'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCurrency(cashFlowSummary.finalCash, baseCurrency)}
            </p>
          </div>
        </div>
      )}

      {!isMobile && !isCashFlow && (
        <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-2 shrink-0">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>Ingresos</span>
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            </div>
            <p className="text-sm sm:text-base font-bold text-emerald-600 dark:text-emerald-400 mt-1 truncate tabular-nums">
              {formatCurrency(incomeSummary.totalIncome, baseCurrency)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>Gastos</span>
              <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
            </div>
            <p className="text-sm sm:text-base font-bold text-rose-600 dark:text-rose-400 mt-1 truncate tabular-nums">
              {formatCurrency(Math.abs(incomeSummary.totalExpense), baseCurrency)}
            </p>
          </div>

          <div className="bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-900/60 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-300 text-xs font-semibold">
              <span>Resultado Neto</span>
              <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <p
              className={`text-sm sm:text-base font-bold mt-1 truncate tabular-nums ${
                incomeSummary.netProfit >= 0
                  ? 'text-indigo-950 dark:text-indigo-100'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {formatCurrency(incomeSummary.netProfit, baseCurrency)}
            </p>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-2xs flex flex-col justify-between">
            <div className="flex items-center justify-between text-slate-400 text-xs font-medium">
              <span>Margen Neto</span>
              <Percent className="w-3.5 h-3.5 text-slate-400" />
            </div>
            <p
              className={`text-sm sm:text-base font-bold mt-1 truncate tabular-nums ${
                incomeSummary.profitMargin >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {incomeSummary.profitMargin.toFixed(1)}%
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="p-3 text-xs text-rose-700 bg-rose-50 dark:bg-rose-950/20 dark:text-rose-400 rounded-xl border border-rose-200/40 shrink-0">
          {error}
        </div>
      )}

      {/* 3. Main Content: Mobile View or Desktop Grid */}
      <div className="flex-1 w-full min-h-0 overflow-hidden">{renderMainContent()}</div>
    </div>
  );
}
