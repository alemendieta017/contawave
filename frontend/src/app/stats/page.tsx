'use client';

import React, { useState, useEffect } from 'react';
import { api } from '../../services/api';
import PieChart from '../../components/PieChart';
import NetWorthChart from '../../components/stats/NetWorthChart';
import IncomeStatementChart from '../../components/IncomeStatementChart';
import { ShieldAlert } from 'lucide-react';
import { NetWorthEvolutionResponse } from '@sistema-contable/shared';

type StatItem = {
  accountId: string;
  accountName: string;
  amount: number;
  percentage: number;
};

export default function StatsPage() {
  const [period, setPeriod] = useState(new Date().toISOString().substring(0, 7)); // 'YYYY-MM'
  const [type, setType] = useState<'EXPENSE' | 'INCOME'>('EXPENSE');

  const [stats, setStats] = useState<StatItem[]>([]);
  const [netWorthData, setNetWorthData] = useState<NetWorthEvolutionResponse | null>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchData();
  }, [period, type]);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError('');

      // Fetch statistics, high-speed net worth evolution snapshot time-series, and transactions in parallel
      const [statData, evolutionData, txList] = await Promise.all([
        api.reports.statistics(period, type, new Date().getTimezoneOffset()),
        api.reports.netWorthEvolution(),
        api.transactions.list(),
      ]);

      setStats(statData || []);
      setNetWorthData(evolutionData || null);
      setTransactions(txList || []);
    } catch (err: any) {
      setError(err.message || 'Error al cargar estadísticas contables.');
    } finally {
      setLoading(false);
    }
  };

  // Build Monthly income vs expense comparative data (last 6 months)
  const getMonthlyComparative = () => {
    const months = [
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
    ];

    const comparative: Record<
      string,
      { monthName: string; income: number; expense: number; monthVal: number }
    > = {};

    // Initialize past 6 months
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      comparative[key] = {
        monthName: `${months[d.getMonth()]} ${String(d.getFullYear()).substring(2)}`,
        income: 0,
        expense: 0,
        monthVal: d.getMonth(),
      };
    }

    transactions.forEach((tx) => {
      const txDate = new Date(tx.accountingDate + 'T00:00:00');
      const key = `${txDate.getFullYear()}-${String(txDate.getMonth() + 1).padStart(2, '0')}`;

      if (comparative[key]) {
        tx.entries.forEach((entry: any) => {
          if (entry.entryType === 'CREDIT' && entry.account?.type === 'INCOME') {
            comparative[key].income += Number(entry.amountBase || entry.amount);
          }
          if (entry.entryType === 'DEBIT' && entry.account?.type === 'EXPENSE') {
            comparative[key].expense += Number(entry.amountBase || entry.amount);
          }
        });
      }
    });

    return Object.values(comparative);
  };

  if (loading) {
    return (
      <div className="text-center py-12">
        <div className="w-8 h-8 border-4 border-indigo-500 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
        <span className="text-xs text-slate-400 font-semibold">Cargando reportes gráficos...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-800 dark:text-slate-100">
            Estadísticas e Informes
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Información analítica visual de sus flujos financieros
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3.5 text-xs text-red-700 bg-red-50 dark:bg-red-950/30 dark:text-red-400 rounded-2xl border border-red-200 flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Control Panel selectors */}
      <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm flex flex-col sm:flex-row gap-4 items-center justify-between">
        <div className="flex items-center space-x-3.5 w-full sm:w-auto">
          <span className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
            Seleccionar Mes:
          </span>
          <input
            type="month"
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2 text-xs outline-none font-bold text-indigo-600 dark:text-indigo-400 focus:border-indigo-500"
          />
        </div>

        {/* Expense/Income Toggle tabs */}
        <div className="grid grid-cols-2 gap-1 bg-slate-500 dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800 p-0.5 rounded-xl w-full sm:w-60 text-xs">
          <button
            onClick={() => setType('EXPENSE')}
            className={`py-2 font-bold rounded-lg transition duration-150 ${
              type === 'EXPENSE'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/10'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Egresos
          </button>
          <button
            onClick={() => setType('INCOME')}
            className={`py-2 font-bold rounded-lg transition duration-150 ${
              type === 'INCOME'
                ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/10'
                : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Ingresos
          </button>
        </div>
      </div>

      {/* Main Charts Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Doughnut Chart Distribution */}
        <div className="space-y-2">
          <span className="text-3xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
            Distribución de {type === 'EXPENSE' ? 'Gastos' : 'Ingresos'}
          </span>
          <PieChart data={stats} type={type} />
        </div>

        {/* Income vs Expense Comparative Bar Chart */}
        <div className="space-y-2">
          <span className="text-3xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
            Historial de Comparativa
          </span>
          <IncomeStatementChart data={getMonthlyComparative()} />
        </div>

        {/* Net Worth Line/Area Curve Chart */}
        <div className="lg:col-span-2 space-y-2">
          <span className="text-3xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest px-1">
            Evolución del Patrimonio Neto
          </span>
          <NetWorthChart
            data={
              netWorthData || {
                history: [],
                latest: { assets: 0, liabilities: 0, netWorth: 0 },
                change12Months: 0,
                changePercentage: 0,
              }
            }
          />
        </div>
      </div>
    </div>
  );
}
