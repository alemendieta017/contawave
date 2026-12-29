'use client';

import React, { useState } from 'react';
import {
  ArrowUpRight,
  ArrowDownLeft,
  ChevronDown,
  ChevronUp,
  Trash2,
  Copy,
  Edit,
  ExternalLink,
  Lock,
} from 'lucide-react';
import Link from 'next/link';
import type { TransactionOriginModule } from '@sistema-contable/shared';
import { cn, formatCurrency, CurrencyInfo } from '../lib/utils';

interface Entry {
  id: string;
  accountId: string;
  entryType: 'DEBIT' | 'CREDIT';
  amount: number;
  amountBase?: number;
  account: {
    id: string;
    name: string;
    type: string;
    currency?: CurrencyInfo;
  };
}

interface Transaction {
  id: string;
  accountingDate: string;
  createdAt?: string;
  description: string;
  originModule?: TransactionOriginModule;
  originEntityId?: string | null;
  entries: Entry[];
}

function getOriginMeta(
  originModule?: TransactionOriginModule,
  originEntityId?: string | null,
): { label: string; href: string | null } | null {
  if (!originModule || originModule === 'MANUAL') return null;
  switch (originModule) {
    case 'COMMITMENT':
      return {
        label: 'Pagos y Cobros',
        href: originEntityId ? `/commitments/${originEntityId}` : '/commitments',
      };
    case 'LOAN':
      return {
        label: 'Préstamos',
        href: originEntityId ? `/loans/${originEntityId}` : '/loans',
      };
    case 'CREDIT_CARD':
      return {
        label: 'Tarjetas de Crédito',
        href: originEntityId ? `/credit-cards/${originEntityId}` : '/credit-cards',
      };
    case 'BALANCE_ADJUSTMENT':
      return { label: 'Ajuste de Saldo', href: '/accounts' };
    default:
      return { label: 'Módulo Vinculado', href: null };
  }
}

interface DailyViewProps {
  transactions: Transaction[];
  onDelete: (id: string) => void;
  baseCurrency?: CurrencyInfo;
}

export default function DailyView({ transactions, onDelete, baseCurrency }: DailyViewProps) {
  const [expandedTxId, setExpandedTxId] = useState<string | null>(null);

  const toggleExpand = (id: string) => {
    setExpandedTxId((prevId) => (prevId === id ? null : id));
  };

  // Group by date (YYYY-MM-DD)
  const grouped: Record<string, Transaction[]> = {};
  for (const tx of transactions) {
    const dStr = tx.accountingDate;
    if (!grouped[dStr]) {
      grouped[dStr] = [];
    }
    grouped[dStr].push(tx);
  }

  // Sort dates descending
  const sortedDates = Object.keys(grouped).sort((a, b) => b.localeCompare(a));

  if (transactions.length === 0) {
    return (
      <div className="text-center py-6 bg-white dark:bg-slate-800 rounded-2xl border border-slate-100 dark:border-slate-700">
        <p className="text-xs text-slate-400 dark:text-slate-500">
          No hay transacciones cargadas para este período.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {sortedDates.map((dateStr) => {
        const dayTxs = grouped[dateStr];
        const sortedDayTxs = [...dayTxs].sort((a, b) => {
          const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          if (timeA !== timeB) return timeB - timeA;
          return b.id.localeCompare(a.id);
        });
        const dateObj = new Date(dateStr + 'T00:00:00');

        // Sum total flows for the day (aggregates in base currency)
        let dayDebits = 0;
        dayTxs.forEach((t) => {
          t.entries
            .filter((e) => e.entryType === 'DEBIT')
            .forEach((e) => {
              dayDebits += Number(e.amountBase || e.amount);
            });
        });

        return (
          <div key={dateStr} className="space-y-1">
            {/* Day Header */}
            <div className="flex justify-between items-center px-1">
              <span className="text-xs font-bold text-slate-400 dark:text-slate-400 uppercase tracking-widest">
                {dateObj.toLocaleDateString('es-ES', {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                })}
              </span>
              <span className="text-3xs font-semibold text-slate-400 shrink-0 whitespace-nowrap">
                Flujo del día:{' '}
                <span className="font-bold tracking-tight tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                  {formatCurrency(dayDebits, baseCurrency)}
                </span>
              </span>
            </div>

            {/* Day Transactions */}
            <div className="space-y-1">
              {sortedDayTxs.map((tx) => {
                const isExpanded = expandedTxId === tx.id;
                const originMeta = getOriginMeta(tx.originModule, tx.originEntityId);
                const isControlled = Boolean(originMeta);

                // Check dominant type for icon
                const firstDebit = tx.entries.find((e) => e.entryType === 'DEBIT');
                const firstCredit = tx.entries.find((e) => e.entryType === 'CREDIT');
                const isExpense = firstDebit?.account?.type === 'EXPENSE';
                const isIncome = firstCredit?.account?.type === 'INCOME';

                const txAmount = firstDebit?.amount || 0;
                return (
                  <div
                    key={tx.id}
                    className={`bg-white dark:bg-slate-800 rounded-2xl border transition-all duration-200 shadow-sm ${
                      isExpanded
                        ? 'border-indigo-500/25 dark:border-indigo-500/30 shadow-md shadow-indigo-500/5'
                        : 'border-slate-100 dark:border-slate-700 hover:border-slate-200'
                    }`}
                  >
                    {/* Main Row */}
                    <div
                      onClick={() => toggleExpand(tx.id)}
                      className="p-2 flex items-center justify-between gap-2 cursor-pointer select-none"
                    >
                      <div className="flex items-center space-x-2 min-w-0">
                        {/* Transaction Icon */}
                        <div
                          className={cn(
                            'w-7 h-7 rounded-xl flex items-center justify-center border shrink-0',
                            (() => {
                              if (isExpense) {
                                return 'bg-red-50 dark:bg-red-950/20 text-red-500 border-red-100 dark:border-red-900/60';
                              }
                              if (isIncome) {
                                return 'bg-green-50 dark:bg-green-950/20 text-green-500 border-green-100 dark:border-green-900/60';
                              }
                              return 'bg-indigo-50 dark:bg-indigo-950/20 text-indigo-500 border-indigo-100 dark:border-indigo-900/60';
                            })(),
                          )}
                        >
                          {isIncome ? (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          )}
                        </div>

                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                            {tx.description}
                          </p>
                          <p className="text-3xs text-slate-400 mt-0.5">
                            {tx.entries.length} apuntes
                            {originMeta && (
                              <span className="ml-1.5 inline-flex items-center gap-0.5 text-indigo-600 dark:text-indigo-400 font-bold uppercase tracking-wider text-5xs bg-indigo-50 dark:bg-indigo-950/30 px-1.5 py-0.5 rounded-md">
                                <Lock className="w-2.5 h-2.5" />
                                {originMeta.label}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center space-x-2 text-right shrink-0">
                        <div className="shrink-0">
                          <p
                            className={cn(
                              'text-xs font-bold tracking-tight tabular-nums whitespace-nowrap shrink-0',
                              (() => {
                                if (isExpense) return 'text-red-500';
                                if (isIncome) return 'text-emerald-600 dark:text-emerald-400';
                                return 'text-indigo-600 dark:text-indigo-400';
                              })(),
                            )}
                          >
                            {formatCurrency(
                              txAmount,
                              firstDebit?.account?.currency || baseCurrency,
                            )}
                          </p>
                        </div>

                        <div className="text-slate-400 shrink-0">
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </div>
                      </div>
                    </div>
                    {/* Expandable Split Details Table */}
                    {isExpanded && (
                      <div className="px-4 pb-3 pt-3 bg-slate-50/50 dark:bg-slate-900/30 border-t border-slate-200 dark:border-slate-700/80 rounded-b-2xl animate-in fade-in duration-200">
                        <div className="space-y-3">
                          <p className="font-bold text-3xs text-slate-400 dark:text-slate-400 uppercase tracking-widest px-1">
                            Detalles del Asiento
                          </p>

                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-slate-200/60 dark:border-slate-800/80 text-slate-400 dark:text-slate-500 font-bold uppercase tracking-wider text-3xs">
                                  <th className="py-2 px-2 text-left font-semibold">
                                    Cuenta / Categoría
                                  </th>
                                  <th className="py-2 px-2 text-right w-28 sm:w-36 font-semibold">
                                    Debe
                                  </th>
                                  <th className="py-2 px-2 text-right w-28 sm:w-36 font-semibold">
                                    Haber
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50 font-medium text-slate-600 dark:text-slate-300">
                                {tx.entries.map((entry) => {
                                  const entryCurrency = entry.account?.currency || baseCurrency;
                                  return (
                                    <tr
                                      key={entry.id}
                                      className="hover:bg-slate-50/40 dark:hover:bg-slate-800/40 transition duration-150"
                                    >
                                      <td className="py-2.5 px-2">
                                        <div className="flex items-center gap-2">
                                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                                            {entry.account.name}
                                          </span>
                                          <span className="text-4xs font-bold uppercase bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-400 px-1.5 py-0.5 rounded-md tracking-wider">
                                            {entry.account.type}
                                          </span>
                                        </div>
                                      </td>
                                      <td className="py-2.5 px-2 text-right">
                                        {entry.entryType === 'DEBIT' ? (
                                          <span className="font-bold tracking-tight tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                                            {formatCurrency(entry.amount, entryCurrency)}
                                          </span>
                                        ) : (
                                          <span className="text-slate-300 dark:text-slate-600 font-normal select-none">
                                            —
                                          </span>
                                        )}
                                      </td>
                                      <td className="py-2.5 px-2 text-right">
                                        {entry.entryType === 'CREDIT' ? (
                                          <span className="font-bold tracking-tight tabular-nums whitespace-nowrap text-slate-800 dark:text-slate-200">
                                            {formatCurrency(entry.amount, entryCurrency)}
                                          </span>
                                        ) : (
                                          <span className="text-slate-300 dark:text-slate-600 font-normal select-none">
                                            —
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>

                          {/* Transaction action toolbar */}
                          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                            {isControlled ? (
                              <div className="flex flex-wrap items-center justify-between w-full gap-2">
                                <span className="text-2xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                  <Lock className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                                  <span>
                                    Asiento gestionado desde{' '}
                                    <strong className="text-slate-700 dark:text-slate-200">
                                      {originMeta?.label}
                                    </strong>
                                  </span>
                                </span>
                                {originMeta?.href && (
                                  <Link
                                    href={originMeta.href}
                                    onClick={(e) => e.stopPropagation()}
                                    className="flex items-center gap-1.5 py-1.5 px-3 min-h-11 sm:min-h-9 border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/30 hover:bg-indigo-100 dark:hover:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 rounded-lg font-bold text-3xs transition duration-200 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  >
                                    <span>Gestionar en {originMeta.label}</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </Link>
                                )}
                              </div>
                            ) : (
                              <>
                                {/* Delete Button */}
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onDelete(tx.id);
                                  }}
                                  className="flex items-center gap-1.5 py-1.5 px-3 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/20 text-slate-500 hover:text-red-600 dark:text-slate-400 rounded-xl font-bold text-3xs transition duration-200 shadow-sm"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Eliminar</span>
                                </button>

                                {/* Clone Button */}
                                <Link
                                  href={`/transactions/new?cloneFrom=${tx.id}`}
                                  className="flex items-center gap-1.5 py-1.5 px-3 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl font-bold text-3xs transition duration-200 shadow-sm"
                                >
                                  <Copy className="w-3 h-3" />
                                  <span>Duplicar</span>
                                </Link>

                                {/* Edit Button */}
                                <Link
                                  href={`/transactions/new?edit=${tx.id}`}
                                  className="flex items-center gap-1.5 py-1.5 px-3 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl font-bold text-3xs transition duration-200 shadow-sm"
                                >
                                  <Edit className="w-3 h-3" />
                                  <span>Editar</span>
                                </Link>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
