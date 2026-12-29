'use client';

import React from 'react';
import { formatCurrency, CurrencyInfo } from '../lib/utils';

interface Entry {
  accountId: string;
  entryType: 'DEBIT' | 'CREDIT';
  amount: number;
  amountBase?: number;
  account: {
    type: string;
  };
}

interface Transaction {
  id: string;
  accountingDate: string;
  entries: Entry[];
}

interface CalendarViewProps {
  transactions: Transaction[];
  baseCurrency?: CurrencyInfo;
  currentDate: Date;
}

function accumulateTransactionFlows(entries: Entry[]): { income: number; expense: number } {
  let income = 0;
  let expense = 0;
  for (const entry of entries) {
    const val = Number(entry.amountBase || entry.amount);
    if (entry.entryType === 'CREDIT' && entry.account?.type === 'INCOME') {
      income += val;
    } else if (entry.entryType === 'DEBIT' && entry.account?.type === 'EXPENSE') {
      expense += val;
    }
  }
  return { income, expense };
}

function buildDayStats(
  transactions: Transaction[],
  year: number,
  month: number,
  daysInMonth: number,
): Record<number, { income: number; expense: number; net: number }> {
  const dayStats: Record<number, { income: number; expense: number; net: number }> = {};
  for (let i = 1; i <= daysInMonth; i++) {
    dayStats[i] = { income: 0, expense: 0, net: 0 };
  }

  for (const tx of transactions) {
    const txDateObj = new Date(tx.accountingDate + 'T00:00:00');
    if (txDateObj.getFullYear() !== year || txDateObj.getMonth() !== month) continue;

    const bucket = dayStats[txDateObj.getDate()];
    if (!bucket) continue;

    const { income, expense } = accumulateTransactionFlows(tx.entries);
    bucket.income += income;
    bucket.expense += expense;
    bucket.net += income - expense;
  }

  return dayStats;
}

export default function CalendarView({
  transactions,
  baseCurrency,
  currentDate,
}: CalendarViewProps) {
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0-11

  const daysOfWeek = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

  // Helper calendar functions
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startDayOfWeek = new Date(year, month, 1).getDay(); // 0 (Sun) to 6 (Sat)

  // Aggregate day-by-day statistics
  const dayStats = buildDayStats(transactions, year, month, daysInMonth);

  // Preceding empty slots
  const blankSlots = Array.from({ length: startDayOfWeek }, () => null);
  // Month days slots
  const daySlots = Array.from({ length: daysInMonth }, (_, i) => i + 1);
  const totalSlots = [...blankSlots, ...daySlots];

  return (
    <div className="space-y-3">
      {/* Grid Sheet */}
      <div className="bg-white dark:bg-slate-800 rounded-2xl p-2 border border-slate-100 dark:border-slate-700 shadow-sm overflow-x-auto">
        <div className="min-w-[var(--calendar-min-w)] space-y-1">
          {/* Days of Week Headers */}
          <div className="grid grid-cols-7 gap-2 text-center border-b border-slate-100 dark:border-slate-700 pb-1">
            {daysOfWeek.map((day) => (
              <span
                key={day}
                className="text-3xs font-bold text-slate-400 dark:text-slate-400 uppercase tracking-widest"
              >
                {day}
              </span>
            ))}
          </div>

          {/* Calendar Slots */}
          <div className="grid grid-cols-7 gap-2">
            {totalSlots.map((dayNum, index) => {
              if (dayNum === null) {
                return (
                  <div
                    key={`blank-${index}`}
                    className="min-h-16 bg-slate-50/30 dark:bg-slate-900/10 rounded-xl border border-transparent"
                  />
                );
              }

              const stats = dayStats[dayNum];
              const hasFlow = stats && (stats.income > 0 || stats.expense > 0);

              return (
                <div
                  key={`day-${dayNum}`}
                  className={`min-h-16 p-1.5 rounded-xl border flex flex-col justify-between transition duration-150 ${
                    hasFlow
                      ? 'bg-indigo-50/10 dark:bg-indigo-950/5 border-indigo-200 dark:border-indigo-800'
                      : 'bg-white dark:bg-slate-800 border-slate-100 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  {/* Day Number */}
                  <span className="text-3xs font-bold text-slate-700 dark:text-slate-300">
                    {dayNum}
                  </span>

                  {/* Flow Data */}
                  {hasFlow ? (
                    <div className="space-y-0.5 text-right">
                      {stats.income > 0 && (
                        <p className="text-5xs font-bold text-green-500 leading-none">
                          +{formatCurrency(stats.income, baseCurrency)}
                        </p>
                      )}
                      {stats.expense > 0 && (
                        <p className="text-5xs font-bold text-red-500 leading-none">
                          -{formatCurrency(stats.expense, baseCurrency)}
                        </p>
                      )}
                      <p
                        className={`text-4xs font-bold border-t border-slate-100 dark:border-slate-700 pt-0.5 mt-0.5 leading-none ${
                          stats.net >= 0
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-red-500 dark:text-red-400'
                        }`}
                      >
                        {formatCurrency(stats.net, baseCurrency)}
                      </p>
                    </div>
                  ) : (
                    <span className="text-5xs text-slate-300 dark:text-slate-500 text-right font-semibold">
                      Sin flujo
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
