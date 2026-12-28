'use client';

import React, { useState } from 'react';
import {
  ChevronRight,
  ChevronDown,
  File,
  TrendingUp,
  TrendingDown,
  Wallet,
  Building2,
  ShieldCheck,
} from 'lucide-react';
import { formatCurrency, type CurrencyInfo } from '../../lib/utils';
import {
  formatMonthHeader,
  getAccountDepth,
  getContactSubRows,
  getPeriodBadgeMeta,
  getSubtreeValue,
  hasAccountChildren,
  type AccountForecastItem,
  type ForecastFlowFilter,
  type ForecastReportType,
  type MonthForecastItem,
} from './forecast-helpers';

export type { AccountForecastItem, MonthForecastItem };

export interface ForecastMatrixGridProps {
  type: ForecastReportType;
  months: MonthForecastItem[];
  accounts: AccountForecastItem[];
  baseCurrency?: CurrencyInfo | null;
}

interface SectionHeaderRowProps {
  colSpan: number;
  label: string;
  badgeClass: string;
  isCollapsed: boolean;
  onToggle: () => void;
}

const SectionHeaderRow: React.FC<SectionHeaderRowProps> = ({
  colSpan,
  label,
  badgeClass,
  isCollapsed,
  onToggle,
}) => (
  <tr className="bg-slate-100/70 dark:bg-slate-950 font-bold border-t border-b border-slate-200 dark:border-slate-800">
    <td
      colSpan={colSpan}
      onClick={onToggle}
      className="p-0 font-sans bg-slate-100/90 dark:bg-slate-950 cursor-pointer select-none"
    >
      <div className="sticky left-0 px-4 py-2.5 flex items-center space-x-2 w-max">
        <span className={`px-2 py-0.5 rounded-lg text-xs font-bold border ${badgeClass}`}>
          {label}
        </span>
        <span className="text-slate-400">
          {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </div>
    </td>
  </tr>
);

interface SubtotalRowProps {
  label: string;
  icon: React.ReactNode;
  months: MonthForecastItem[];
  getValue: (m: MonthForecastItem) => number;
  baseCurrency?: CurrencyInfo | null;
  tone: 'emerald' | 'rose';
}

const SubtotalRow: React.FC<SubtotalRowProps> = ({
  label,
  icon,
  months,
  getValue,
  baseCurrency,
  tone,
}) => {
  const isEmerald = tone === 'emerald';
  const rowBg = isEmerald
    ? 'bg-emerald-50/40 dark:bg-emerald-950/20 border-emerald-200/60 dark:border-emerald-900/60'
    : 'bg-rose-50/40 dark:bg-rose-950/20 border-rose-200/60 dark:border-rose-900/60';
  const stickyCell = isEmerald
    ? 'border-emerald-200/60 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300 bg-emerald-50 dark:bg-slate-950'
    : 'border-rose-200/60 dark:border-rose-900/60 text-rose-800 dark:text-rose-300 bg-rose-50 dark:bg-slate-950';
  const valueCell = isEmerald
    ? 'border-emerald-200/60 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300'
    : 'border-rose-200/60 dark:border-rose-900/60 text-rose-700 dark:text-rose-300';
  const totalCell = isEmerald
    ? 'text-emerald-800 dark:text-emerald-200 bg-emerald-100/40 dark:bg-slate-900'
    : 'text-rose-800 dark:text-rose-200 bg-rose-100/40 dark:bg-slate-900';
  const total = months.reduce((acc, m) => acc + getValue(m), 0);

  return (
    <tr className={`${rowBg} font-bold border-t border-b h-9`}>
      <td className={`px-3 py-2 border-r font-sans sticky left-0 truncate ${stickyCell}`}>
        <div className="flex items-center space-x-1.5">
          {icon}
          <span>{label}</span>
        </div>
      </td>
      {months.map((m) => (
        <td
          key={m.periodId}
          className={`p-2 text-right border-r tabular-nums whitespace-nowrap ${valueCell}`}
        >
          {formatCurrency(getValue(m), baseCurrency)}
        </td>
      ))}
      <td className={`p-2 text-right tabular-nums font-bold tracking-tight truncate ${totalCell}`}>
        {formatCurrency(total, baseCurrency)}
      </td>
    </tr>
  );
};

export const ForecastMatrixGrid: React.FC<ForecastMatrixGridProps> = ({
  type,
  months,
  accounts,
  baseCurrency,
}) => {
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({
    income: false,
    expenses: false,
    assetInflow: false,
    assetOutflow: false,
  });

  const [expandedAccounts, setExpandedAccounts] = useState<Record<string, boolean>>({});
  const periodIds = months.map((m) => m.periodId);

  const toggleSection = (sectionKey: string) => {
    setCollapsedSections((prev) => ({
      ...prev,
      [sectionKey]: !prev[sectionKey],
    }));
  };

  const toggleAccount = (accId: string) => {
    setExpandedAccounts((prev) => ({
      ...prev,
      [accId]: !prev[accId],
    }));
  };

  const isAccountVisible = (acc: AccountForecastItem) => {
    let parentId = acc.parentId;
    while (parentId) {
      if (!expandedAccounts[parentId]) {
        return false;
      }
      const parent = accounts.find((a) => a.accountId === parentId);
      parentId = parent ? parent.parentId : null;
    }
    return true;
  };

  const hasNonZeroFlow = (accId: string, flowFilter: ForecastFlowFilter): boolean => {
    return months.some((m) => getSubtreeValue(accounts, accId, m.periodId, flowFilter) !== 0);
  };

  const getSubtreeRowTotal = (accId: string, flowFilter: ForecastFlowFilter): number => {
    return months.reduce(
      (acc, m) => acc + getSubtreeValue(accounts, accId, m.periodId, flowFilter),
      0,
    );
  };

  const renderAccountRow = (acc: AccountForecastItem, flowFilter: ForecastFlowFilter) => {
    if (!isAccountVisible(acc)) return null;

    const depth = getAccountDepth(accounts, acc);
    const childrenPresent = hasAccountChildren(accounts, acc.accountId);
    const contactSubRows = getContactSubRows(acc, flowFilter, periodIds);
    const expandable = childrenPresent || contactSubRows.length > 0;
    const isExpanded = expandedAccounts[acc.accountId];
    const rowTotal = getSubtreeRowTotal(acc.accountId, flowFilter);

    const directChildren = accounts
      .filter((a) => a.parentId === acc.accountId)
      .filter((child) =>
        flowFilter === 'DEFAULT' ? true : hasNonZeroFlow(child.accountId, flowFilter),
      );

    return (
      <React.Fragment key={acc.accountId}>
        <tr className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors h-9">
          {/* Sticky left Account Name */}
          <td
            className="px-3 py-1.5 border-r border-slate-200 dark:border-slate-800 sticky left-0 z-10 bg-white dark:bg-slate-900 truncate"
            style={{ paddingLeft: `${Math.max(12, depth * 20 + 12)}px` }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              {expandable ? (
                <button
                  type="button"
                  onClick={() => toggleAccount(acc.accountId)}
                  className="p-1 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-md transition-colors cursor-pointer shrink-0 text-slate-500 dark:text-slate-400"
                  title={isExpanded ? 'Colapsar' : 'Expandir'}
                >
                  {isExpanded ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
              ) : (
                <span className="w-4 h-4 shrink-0 flex items-center justify-center text-slate-400">
                  <File className="w-3 h-3" />
                </span>
              )}
              <span
                className={`truncate block text-xs font-medium ${
                  expandable
                    ? 'text-slate-900 dark:text-slate-100'
                    : 'text-slate-700 dark:text-slate-300'
                }`}
              >
                {acc.accountName}
              </span>
            </div>
          </td>

          {/* Month Columns */}
          {months.map((m) => {
            const rawVal = getSubtreeValue(accounts, acc.accountId, m.periodId, flowFilter);
            const val =
              acc.accountType === 'EXPENSE' || flowFilter === 'CASH_OUT'
                ? Math.abs(rawVal)
                : rawVal;
            return (
              <td
                key={m.periodId}
                className={`p-2 text-right border-r border-slate-200/60 dark:border-slate-800/60 text-xs tabular-nums whitespace-nowrap ${
                  val !== 0
                    ? 'font-medium text-slate-800 dark:text-slate-200'
                    : 'text-slate-400 dark:text-slate-600'
                }`}
              >
                {val === 0 ? '—' : formatCurrency(val, baseCurrency)}
              </td>
            );
          })}

          {/* Row Total */}
          {(() => {
            const absRowTotal =
              acc.accountType === 'EXPENSE' || flowFilter === 'CASH_OUT'
                ? Math.abs(rowTotal)
                : rowTotal;
            return (
              <td className="p-2 text-right text-xs font-semibold text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-900/80 tabular-nums truncate">
                {absRowTotal === 0 ? '—' : formatCurrency(absRowTotal, baseCurrency)}
              </td>
            );
          })()}
        </tr>

        {isExpanded &&
          contactSubRows.map((sub, idx) => {
            const prefix = idx === contactSubRows.length - 1 ? '└─ ' : '├─ ';
            const subRowTotal = months.reduce(
              (sum, m) => sum + Math.abs(sub.valuesByPeriod?.[m.periodId] ?? 0),
              0,
            );
            return (
              <tr
                key={`${acc.accountId}-contact-${sub.contactId ?? 'none'}-${idx}`}
                className="bg-slate-50/40 dark:bg-slate-900/40 h-8 text-xs"
              >
                <td
                  className="px-3 py-1 border-r border-slate-200 dark:border-slate-800 sticky left-0 z-10 bg-slate-50 dark:bg-slate-900/95 truncate"
                  style={{ paddingLeft: `${Math.max(24, (depth + 1) * 20 + 12)}px` }}
                >
                  <span className="truncate block text-xs font-normal text-slate-600 dark:text-slate-400">
                    {prefix}
                    {sub.contactName}
                  </span>
                </td>
                {months.map((m) => {
                  const subVal = Math.abs(sub.valuesByPeriod?.[m.periodId] ?? 0);
                  return (
                    <td
                      key={m.periodId}
                      className={`p-2 text-right border-r border-slate-200/60 dark:border-slate-800/60 text-xs tabular-nums whitespace-nowrap ${
                        subVal !== 0
                          ? 'font-normal text-slate-700 dark:text-slate-300'
                          : 'text-slate-400 dark:text-slate-600'
                      }`}
                    >
                      {subVal === 0 ? '—' : formatCurrency(subVal, baseCurrency)}
                    </td>
                  );
                })}
                <td className="p-2 text-right text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/80 tabular-nums truncate">
                  {subRowTotal === 0 ? '—' : formatCurrency(subRowTotal, baseCurrency)}
                </td>
              </tr>
            );
          })}

        {isExpanded && directChildren.map((child) => renderAccountRow(child, flowFilter))}
      </React.Fragment>
    );
  };

  const colSpan = months.length + 2;

  return (
    <div className="flex flex-col h-full w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs text-left border-collapse table-fixed min-w-full">
          {/* Table Header */}
          <thead className="bg-slate-100/90 dark:bg-slate-950 sticky top-0 z-20 font-sans border-b border-slate-200 dark:border-slate-800 backdrop-blur-xs">
            <tr>
              <th className="p-3 w-56 sm:w-72 font-bold text-slate-800 dark:text-slate-200 border-r border-slate-200/60 dark:border-slate-800/60 sticky left-0 bg-slate-100 dark:bg-slate-950 z-30 truncate">
                Concepto / Partida
              </th>
              {months.map((m) => {
                const { label, year } = formatMonthHeader(m.periodName);
                const { badgeClass, badgeLabel } = getPeriodBadgeMeta(m);
                return (
                  <th
                    key={m.periodId}
                    className="p-2.5 w-28 sm:w-36 text-right font-bold text-slate-800 dark:text-slate-200 border-r border-slate-200/60 dark:border-slate-800/60"
                  >
                    <div className="flex flex-col items-end justify-center space-y-1">
                      <div className="flex items-center space-x-1">
                        <span className="text-xs font-bold">{label}</span>
                        {year && (
                          <span className="text-2xs text-slate-400 font-medium">{year}</span>
                        )}
                      </div>
                      <span
                        className={`text-2xs px-2 py-0.5 rounded-full font-bold uppercase tracking-wider border ${badgeClass}`}
                      >
                        {badgeLabel}
                      </span>
                    </div>
                  </th>
                );
              })}
              <th className="p-3 w-28 sm:w-36 text-right font-bold text-slate-900 dark:text-slate-100 bg-slate-100/60 dark:bg-slate-900 truncate">
                Total
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {type === 'CASH_FLOW' ? (
              <>
                {/* 1. Saldo Inicial de Caja */}
                <tr className="bg-slate-50/50 dark:bg-slate-950/60 font-bold border-b border-slate-200 dark:border-slate-800 h-9">
                  <td className="px-3 py-2 border-r border-slate-200 dark:border-slate-800 font-sans text-slate-800 dark:text-slate-200 sticky left-0 bg-slate-50/95 dark:bg-slate-950 z-10 truncate">
                    <div className="flex items-center space-x-1.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>Saldo Inicial de Caja</span>
                    </div>
                  </td>
                  {months.map((m) => (
                    <td
                      key={m.periodId}
                      className="p-2 text-right border-r border-slate-200/60 dark:border-slate-800/60 text-slate-800 dark:text-slate-200 tabular-nums whitespace-nowrap"
                    >
                      {formatCurrency(m.initialCash || 0, baseCurrency)}
                    </td>
                  ))}
                  <td className="p-2 text-right text-slate-500 bg-slate-50/80 dark:bg-slate-900/80">
                    —
                  </td>
                </tr>

                {/* 2. Ingresos */}
                <SectionHeaderRow
                  colSpan={colSpan}
                  label="Ingresos"
                  badgeClass="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                  isCollapsed={Boolean(collapsedSections.income)}
                  onToggle={() => toggleSection('income')}
                />
                {!collapsedSections.income &&
                  accounts
                    .filter((a) => a.accountType === 'INCOME' && a.parentId === null)
                    .map((acc) => renderAccountRow(acc, 'DEFAULT'))}

                {/* 3. Entradas de Activo / Pasivo */}
                <SectionHeaderRow
                  colSpan={colSpan}
                  label="Entradas Activo / Pasivo"
                  badgeClass="bg-blue-500/10 text-blue-700 dark:text-blue-300 border-blue-500/30"
                  isCollapsed={Boolean(collapsedSections.assetInflow)}
                  onToggle={() => toggleSection('assetInflow')}
                />
                {!collapsedSections.assetInflow &&
                  accounts
                    .filter(
                      (a) =>
                        (a.accountType === 'ASSET' || a.accountType === 'LIABILITY') &&
                        a.parentId === null &&
                        hasNonZeroFlow(a.accountId, 'CASH_IN'),
                    )
                    .map((acc) => renderAccountRow(acc, 'CASH_IN'))}

                {/* 4. Total Entradas */}
                <SubtotalRow
                  label="Total Entradas"
                  icon={<TrendingUp className="w-3.5 h-3.5 text-emerald-600" />}
                  months={months}
                  getValue={(m) => m.totalEntradas || 0}
                  baseCurrency={baseCurrency}
                  tone="emerald"
                />

                {/* 5. Egresos */}
                <SectionHeaderRow
                  colSpan={colSpan}
                  label="Egresos"
                  badgeClass="bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30"
                  isCollapsed={Boolean(collapsedSections.expenses)}
                  onToggle={() => toggleSection('expenses')}
                />
                {!collapsedSections.expenses &&
                  accounts
                    .filter((a) => a.accountType === 'EXPENSE' && a.parentId === null)
                    .map((acc) => renderAccountRow(acc, 'DEFAULT'))}

                {/* 6. Salidas de Activo / Pasivo */}
                <SectionHeaderRow
                  colSpan={colSpan}
                  label="Salidas Activo / Pasivo"
                  badgeClass="bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30"
                  isCollapsed={Boolean(collapsedSections.assetOutflow)}
                  onToggle={() => toggleSection('assetOutflow')}
                />
                {!collapsedSections.assetOutflow &&
                  accounts
                    .filter(
                      (a) =>
                        (a.accountType === 'ASSET' || a.accountType === 'LIABILITY') &&
                        a.parentId === null &&
                        hasNonZeroFlow(a.accountId, 'CASH_OUT'),
                    )
                    .map((acc) => renderAccountRow(acc, 'CASH_OUT'))}

                {/* 7. Total Salidas */}
                <SubtotalRow
                  label="Total Salidas"
                  icon={<TrendingDown className="w-3.5 h-3.5 text-rose-600" />}
                  months={months}
                  getValue={(m) => Math.abs(m.totalSalidas || 0)}
                  baseCurrency={baseCurrency}
                  tone="rose"
                />

                {/* 8. Flujo Neto del Período */}
                <tr className="bg-slate-100/60 dark:bg-slate-950/70 font-bold border-t border-b border-slate-300 dark:border-slate-700 h-9">
                  <td className="px-3 py-2 border-r border-slate-200 dark:border-slate-800 font-sans text-slate-900 dark:text-slate-100 sticky left-0 bg-slate-100 dark:bg-slate-950 truncate">
                    <div className="flex items-center space-x-1.5">
                      <Wallet className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Flujo Neto</span>
                    </div>
                  </td>
                  {months.map((m) => {
                    const net = m.netFlow || 0;
                    return (
                      <td
                        key={m.periodId}
                        className={`p-2 text-right border-r border-slate-200 dark:border-slate-800 font-bold tracking-tight tabular-nums whitespace-nowrap ${
                          net >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {net > 0 ? '+' : ''}
                        {formatCurrency(net, baseCurrency)}
                      </td>
                    );
                  })}
                  <td className="p-2 text-right font-bold tracking-tight text-slate-900 dark:text-slate-100 bg-slate-200/40 dark:bg-slate-950 tabular-nums truncate">
                    {formatCurrency(
                      months.reduce((acc, m) => acc + (m.netFlow || 0), 0),
                      baseCurrency,
                    )}
                  </td>
                </tr>

                {/* 9. SALDO FINAL DE CAJA */}
                <tr className="bg-indigo-50/70 dark:bg-indigo-950/40 font-bold border-t-2 border-indigo-200 dark:border-indigo-800 h-10">
                  <td className="px-3 py-2 border-r border-indigo-200 dark:border-indigo-800 font-sans text-indigo-900 dark:text-indigo-200 sticky left-0 bg-indigo-50 dark:bg-slate-950 truncate">
                    <div className="flex items-center space-x-1.5">
                      <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span className="tracking-tight">SALDO FINAL DE CAJA</span>
                    </div>
                  </td>
                  {months.map((m) => {
                    const final = m.finalCash || 0;
                    return (
                      <td
                        key={m.periodId}
                        className={`p-2 text-right border-r border-indigo-200 dark:border-indigo-800 font-bold tracking-tight text-xs tabular-nums whitespace-nowrap ${
                          final >= 0
                            ? 'text-indigo-950 dark:text-indigo-100'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatCurrency(final, baseCurrency)}
                      </td>
                    );
                  })}
                  <td className="p-2 text-right font-bold tracking-tight text-indigo-950 dark:text-indigo-100 bg-indigo-100/60 dark:bg-indigo-900/60 tabular-nums truncate">
                    {months.length > 0
                      ? formatCurrency(months[months.length - 1].finalCash || 0, baseCurrency)
                      : '—'}
                  </td>
                </tr>
              </>
            ) : (
              <>
                {/* 1. Ingresos */}
                <SectionHeaderRow
                  colSpan={colSpan}
                  label="Ingresos"
                  badgeClass="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                  isCollapsed={Boolean(collapsedSections.income)}
                  onToggle={() => toggleSection('income')}
                />
                {!collapsedSections.income &&
                  accounts
                    .filter((a) => a.accountType === 'INCOME' && a.parentId === null)
                    .map((acc) => renderAccountRow(acc, 'DEFAULT'))}

                {/* Subtotal Ingresos */}
                <SubtotalRow
                  label="Total Ingresos"
                  icon={<TrendingUp className="w-3.5 h-3.5 text-emerald-600" />}
                  months={months}
                  getValue={(m) => m.income || 0}
                  baseCurrency={baseCurrency}
                  tone="emerald"
                />

                {/* 2. Gastos */}
                <SectionHeaderRow
                  colSpan={colSpan}
                  label="Gastos"
                  badgeClass="bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30"
                  isCollapsed={Boolean(collapsedSections.expenses)}
                  onToggle={() => toggleSection('expenses')}
                />
                {!collapsedSections.expenses &&
                  accounts
                    .filter((a) => a.accountType === 'EXPENSE' && a.parentId === null)
                    .map((acc) => renderAccountRow(acc, 'DEFAULT'))}

                {/* Subtotal Gastos */}
                <SubtotalRow
                  label="Total Gastos"
                  icon={<TrendingDown className="w-3.5 h-3.5 text-rose-600" />}
                  months={months}
                  getValue={(m) => Math.abs(m.expense || 0)}
                  baseCurrency={baseCurrency}
                  tone="rose"
                />

                {/* 3. RESULTADO NETO (P&L) */}
                <tr className="bg-indigo-50/70 dark:bg-indigo-950/40 font-bold border-t-2 border-indigo-200 dark:border-indigo-800 h-10">
                  <td className="px-3 py-2 border-r border-indigo-200 dark:border-indigo-800 font-sans text-indigo-900 dark:text-indigo-200 sticky left-0 bg-indigo-50 dark:bg-slate-950 truncate">
                    <div className="flex items-center space-x-1.5">
                      <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      <span className="tracking-tight">Resultado Neto (P&L)</span>
                    </div>
                  </td>
                  {months.map((m) => {
                    const net = m.netProfit || 0;
                    return (
                      <td
                        key={m.periodId}
                        className={`p-2 text-right border-r border-indigo-200 dark:border-indigo-800 font-bold tracking-tight text-xs tabular-nums whitespace-nowrap ${
                          net >= 0
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatCurrency(net, baseCurrency)}
                      </td>
                    );
                  })}
                  <td className="p-2 text-right font-bold tracking-tight text-indigo-950 dark:text-indigo-100 bg-indigo-100/60 dark:bg-indigo-900/60 tabular-nums truncate">
                    {formatCurrency(
                      months.reduce((acc, m) => acc + (m.netProfit || 0), 0),
                      baseCurrency,
                    )}
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
