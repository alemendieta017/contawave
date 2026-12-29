'use client';

import React, { useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  File,
  Wallet,
  Building2,
  ShieldCheck,
  Percent,
} from 'lucide-react';
import { formatCurrency, type CurrencyInfo } from '../../lib/utils';
import {
  getAccountDepth,
  getContactSubRows,
  getPeriodBadgeMeta,
  getSpanishMonthName,
  getSubtreeValue,
  hasAccountChildren,
  type AccountForecastItem,
  type ForecastFlowFilter,
  type ForecastReportType,
  type MonthForecastItem,
} from './forecast-helpers';

export interface ForecastMobileViewProps {
  type: ForecastReportType;
  months: MonthForecastItem[];
  accounts: AccountForecastItem[];
  activePeriodName: string;
  baseCurrency?: CurrencyInfo | null;
}

interface MobileAccordionSectionProps {
  label: string;
  badgeClass: string;
  count: number;
  amount: number;
  baseCurrency?: CurrencyInfo | null;
  isExpanded: boolean;
  onToggle: () => void;
  emptyText: string;
  children: React.ReactNode;
}

const MobileAccordionSection: React.FC<MobileAccordionSectionProps> = ({
  label,
  badgeClass,
  count,
  amount,
  baseCurrency,
  isExpanded,
  onToggle,
  emptyText,
  children,
}) => (
  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xs">
    <div
      onClick={onToggle}
      className="flex items-center justify-between p-3.5 cursor-pointer select-none bg-slate-50/60 dark:bg-slate-800/30"
    >
      <div className="flex items-center space-x-2.5">
        <span className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${badgeClass}`}>
          {label}
        </span>
        <span className="text-xs text-slate-400">({count})</span>
      </div>

      <div className="flex items-center space-x-2 tabular-nums">
        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
          {formatCurrency(amount, baseCurrency)}
        </span>
        {isExpanded ? (
          <ChevronUp className="w-4 h-4 text-slate-400" />
        ) : (
          <ChevronDown className="w-4 h-4 text-slate-400" />
        )}
      </div>
    </div>

    {isExpanded && (
      <div className="divide-y divide-slate-100 dark:divide-slate-800/50">
        {count === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400">{emptyText}</div>
        ) : (
          children
        )}
      </div>
    )}
  </div>
);

interface ForecastAccountNodeProps {
  type: ForecastReportType;
  accounts: AccountForecastItem[];
  acc: AccountForecastItem;
  activePeriodId: string;
  flowFilter: ForecastFlowFilter;
  baseCurrency?: CurrencyInfo | null;
  expandedAccounts: Record<string, boolean>;
  onToggleAccount: (accId: string) => void;
}

const ForecastAccountNode: React.FC<ForecastAccountNodeProps> = ({
  type,
  accounts,
  acc,
  activePeriodId,
  flowFilter,
  baseCurrency,
  expandedAccounts,
  onToggleAccount,
}) => {
  const depth = getAccountDepth(accounts, acc);
  const childrenPresent = hasAccountChildren(accounts, acc.accountId);
  const contactSubRows = getContactSubRows(acc, flowFilter, [activePeriodId]);
  const isExpandable = childrenPresent || contactSubRows.length > 0;
  const isExpanded = expandedAccounts[acc.accountId];
  const rawVal = getSubtreeValue(accounts, acc.accountId, activePeriodId, flowFilter);
  const val =
    acc.accountType === 'EXPENSE' || flowFilter === 'CASH_OUT' ? Math.abs(rawVal) : rawVal;
  const directChildren = accounts
    .filter((a) => a.parentId === acc.accountId)
    .filter((child) =>
      flowFilter === 'DEFAULT'
        ? true
        : getSubtreeValue(accounts, child.accountId, activePeriodId, flowFilter) !== 0,
    );
  const showFlowBadge =
    type === 'CASH_FLOW' && (acc.accountType === 'ASSET' || acc.accountType === 'LIABILITY');

  return (
    <React.Fragment>
      <div
        className="flex items-center justify-between p-3 active:bg-slate-100 dark:active:bg-slate-800 transition-colors min-h-11 border-b border-slate-100 dark:border-slate-800/60 last:border-b-0"
        style={{ paddingLeft: `${Math.max(12, depth * 16 + 12)}px` }}
      >
        <div className="flex items-center space-x-1.5 flex-1 pr-2 min-w-0">
          {isExpandable ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleAccount(acc.accountId);
              }}
              className="p-1 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors cursor-pointer shrink-0 text-slate-500 dark:text-slate-400"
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
            className={`text-xs block truncate font-medium ${
              isExpandable
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {acc.accountName}
          </span>

          {showFlowBadge && (
            <span
              className="shrink-0 select-none ml-1"
              title={flowFilter === 'CASH_IN' ? 'Entrada de caja' : 'Salida de caja'}
            >
              {flowFilter === 'CASH_IN' ? (
                <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
              )}
            </span>
          )}
        </div>

        <div className="flex items-center space-x-2 shrink-0 tabular-nums">
          <span
            className={`text-xs px-2.5 py-1 rounded-lg font-medium ${
              val === 0
                ? 'text-slate-400 bg-slate-100/60 dark:bg-slate-800/60'
                : 'text-slate-900 dark:text-slate-100 bg-slate-100 dark:bg-slate-800'
            }`}
          >
            {val === 0 ? '—' : formatCurrency(val, baseCurrency)}
          </span>
        </div>
      </div>

      {isExpanded &&
        contactSubRows.map((sub, idx) => {
          const subVal = Math.abs(sub.valuesByPeriod?.[activePeriodId] ?? sub.amount ?? 0);
          const prefix = idx === contactSubRows.length - 1 ? '└─ ' : '├─ ';
          return (
            <div
              key={`${acc.accountId}-contact-${sub.contactId ?? 'none'}-${idx}`}
              className="flex items-center justify-between p-2.5 min-h-11 border-b border-slate-100 dark:border-slate-800/40 bg-slate-50/40 dark:bg-slate-900/30"
              style={{ paddingLeft: `${Math.max(24, (depth + 1) * 16 + 12)}px` }}
            >
              <span className="text-xs font-normal text-slate-600 dark:text-slate-400 truncate pr-2">
                {prefix}
                {sub.contactName}
              </span>
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums shrink-0">
                {subVal === 0 ? '—' : formatCurrency(subVal, baseCurrency)}
              </span>
            </div>
          );
        })}

      {isExpanded &&
        directChildren.map((child) => (
          <ForecastAccountNode
            key={child.accountId}
            type={type}
            accounts={accounts}
            acc={child}
            activePeriodId={activePeriodId}
            flowFilter={flowFilter}
            baseCurrency={baseCurrency}
            expandedAccounts={expandedAccounts}
            onToggleAccount={onToggleAccount}
          />
        ))}
    </React.Fragment>
  );
};

interface CashFlowSummaryGridProps {
  activeMonth?: MonthForecastItem;
  baseCurrency?: CurrencyInfo | null;
}

const CashFlowSummaryGrid: React.FC<CashFlowSummaryGridProps> = ({ activeMonth, baseCurrency }) => {
  const netFlow = activeMonth?.netFlow || 0;
  const finalCash = activeMonth?.finalCash || 0;
  return (
    <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
      <div className="p-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
        <div className="flex items-center justify-between text-slate-500">
          <span className="text-xs">Saldo Inicial</span>
          <Building2 className="w-3 h-3 text-slate-400" />
        </div>
        <p className="font-bold text-slate-800 dark:text-slate-200 tabular-nums text-xs sm:text-sm truncate mt-0.5">
          {formatCurrency(activeMonth?.initialCash || 0, baseCurrency)}
        </p>
      </div>

      <div className="p-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
        <div className="flex items-center justify-between text-slate-500">
          <span className="text-xs">Entradas</span>
          <TrendingUp className="w-3 h-3 text-emerald-500" />
        </div>
        <p className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums text-xs sm:text-sm truncate mt-0.5">
          {formatCurrency(activeMonth?.totalEntradas || 0, baseCurrency)}
        </p>
      </div>

      <div className="p-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
        <div className="flex items-center justify-between text-slate-500">
          <span className="text-xs">Salidas</span>
          <TrendingDown className="w-3 h-3 text-rose-500" />
        </div>
        <p className="font-bold text-rose-600 dark:text-rose-400 tabular-nums text-xs sm:text-sm truncate mt-0.5">
          {formatCurrency(Math.abs(activeMonth?.totalSalidas || 0), baseCurrency)}
        </p>
      </div>

      <div className="p-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
        <div className="flex items-center justify-between text-slate-500">
          <span className="text-xs">Flujo Neto</span>
          <Wallet className="w-3 h-3 text-indigo-500" />
        </div>
        <p
          className={`font-bold tabular-nums text-xs sm:text-sm truncate mt-0.5 ${
            netFlow >= 0
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {netFlow > 0 ? '+' : ''}
          {formatCurrency(netFlow, baseCurrency)}
        </p>
      </div>

      <div className="col-span-2 p-2.5 bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200/80 dark:border-indigo-900/60 rounded-xl flex items-center justify-between">
        <div className="flex items-center space-x-1.5 text-indigo-700 dark:text-indigo-300 font-semibold">
          <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <span className="text-xs">Saldo Final de Caja</span>
        </div>
        <p
          className={`font-bold tracking-tight tabular-nums text-xs sm:text-sm truncate ${
            finalCash >= 0
              ? 'text-indigo-950 dark:text-indigo-100'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {formatCurrency(finalCash, baseCurrency)}
        </p>
      </div>
    </div>
  );
};

interface IncomeSummaryGridProps {
  incomeVal: number;
  expenseVal: number;
  netProfitVal: number;
  marginPct: number;
  baseCurrency?: CurrencyInfo | null;
}

const IncomeSummaryGrid: React.FC<IncomeSummaryGridProps> = ({
  incomeVal,
  expenseVal,
  netProfitVal,
  marginPct,
  baseCurrency,
}) => (
  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-xs">
    <div className="p-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
      <div className="flex items-center justify-between text-slate-500">
        <span className="text-xs">Ingresos</span>
        <TrendingUp className="w-3 h-3 text-emerald-500" />
      </div>
      <p className="font-bold text-emerald-600 dark:text-emerald-400 tabular-nums text-xs sm:text-sm truncate mt-0.5">
        {formatCurrency(incomeVal, baseCurrency)}
      </p>
    </div>

    <div className="p-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
      <div className="flex items-center justify-between text-slate-500">
        <span className="text-xs">Gastos</span>
        <TrendingDown className="w-3 h-3 text-rose-500" />
      </div>
      <p className="font-bold text-rose-600 dark:text-rose-400 tabular-nums text-xs sm:text-sm truncate mt-0.5">
        {formatCurrency(expenseVal, baseCurrency)}
      </p>
    </div>

    <div className="p-2 bg-indigo-50/60 dark:bg-indigo-950/30 rounded-xl">
      <div className="flex items-center justify-between text-indigo-700 dark:text-indigo-300">
        <span className="text-xs font-semibold">Resultado</span>
        <Wallet className="w-3 h-3" />
      </div>
      <p
        className={`font-bold tabular-nums text-xs sm:text-sm truncate mt-0.5 ${
          netProfitVal >= 0
            ? 'text-indigo-700 dark:text-indigo-300'
            : 'text-rose-600 dark:text-rose-400'
        }`}
      >
        {formatCurrency(netProfitVal, baseCurrency)}
      </p>
    </div>

    <div className="p-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl">
      <div className="flex items-center justify-between text-slate-500">
        <span className="text-xs">Margen</span>
        <Percent className="w-3 h-3 text-slate-400" />
      </div>
      <p
        className={`font-bold tabular-nums text-xs sm:text-sm truncate mt-0.5 ${
          marginPct >= 0
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-rose-600 dark:text-rose-400'
        }`}
      >
        {marginPct.toFixed(1)}%
      </p>
    </div>
  </div>
);

export const ForecastMobileView: React.FC<ForecastMobileViewProps> = ({
  type,
  months,
  accounts,
  activePeriodName,
  baseCurrency,
}) => {
  const activeMonth = months.find((m) => m.periodName === activePeriodName) || months[0];
  const activePeriodId = activeMonth?.periodId || '';

  const [expandedSections, setExpandedSections] = useState<Set<string>>(
    () => new Set(['income', 'expenses', 'assetInflow', 'assetOutflow']),
  );

  const [expandedAccounts, setExpandedAccounts] = useState<Record<string, boolean>>({});

  const toggleSection = (sectionKey: string) => {
    setExpandedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionKey)) {
        next.delete(sectionKey);
      } else {
        next.add(sectionKey);
      }
      return next;
    });
  };

  const toggleAccount = (accId: string) => {
    setExpandedAccounts((prev) => ({
      ...prev,
      [accId]: !prev[accId],
    }));
  };

  const renderAccountNode = (acc: AccountForecastItem, flowFilter: ForecastFlowFilter) => (
    <ForecastAccountNode
      key={acc.accountId}
      type={type}
      accounts={accounts}
      acc={acc}
      activePeriodId={activePeriodId}
      flowFilter={flowFilter}
      baseCurrency={baseCurrency}
      expandedAccounts={expandedAccounts}
      onToggleAccount={toggleAccount}
    />
  );

  const monthLabel = activeMonth ? getSpanishMonthName(activeMonth.periodName) : '';

  const incomeVal = activeMonth?.income || 0;
  const expenseVal = Math.abs(activeMonth?.expense || 0);
  const netProfitVal = activeMonth?.netProfit || incomeVal - expenseVal;
  const marginPct = incomeVal > 0 ? (netProfitVal / incomeVal) * 100 : 0;

  const hasActiveOrAnyFlow = (accId: string, flowFilter: ForecastFlowFilter): boolean => {
    if (activePeriodId) {
      return getSubtreeValue(accounts, accId, activePeriodId, flowFilter) !== 0;
    }
    return months.some((m) => getSubtreeValue(accounts, accId, m.periodId, flowFilter) !== 0);
  };

  const rootIncomeAccounts = accounts.filter(
    (a) => a.accountType === 'INCOME' && a.parentId === null,
  );
  const rootExpenseAccounts = accounts.filter(
    (a) => a.accountType === 'EXPENSE' && a.parentId === null,
  );
  const rootAssetLiabilityInflow = accounts.filter(
    (a) =>
      (a.accountType === 'ASSET' || a.accountType === 'LIABILITY') &&
      a.parentId === null &&
      hasActiveOrAnyFlow(a.accountId, 'CASH_IN'),
  );
  const rootAssetLiabilityOutflow = accounts.filter(
    (a) =>
      (a.accountType === 'ASSET' || a.accountType === 'LIABILITY') &&
      a.parentId === null &&
      hasActiveOrAnyFlow(a.accountId, 'CASH_OUT'),
  );

  const { badgeClass: periodBadgeClass, badgeLabel: periodBadgeLabel } =
    getPeriodBadgeMeta(activeMonth);

  return (
    <div className="flex flex-col h-full w-full bg-slate-50 dark:bg-slate-950 overflow-y-auto font-sans">
      {/* 1. Top Summary Card with Month Header and Key KPIs */}
      <div className="p-3">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 shadow-xs space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-baseline space-x-1.5 min-w-0">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 shrink-0">
                {type === 'INCOME_STATEMENT' ? 'Resultados Proyectados' : 'Caja Proyectada'}
              </span>
              <span className="text-xs font-medium text-slate-400 dark:text-slate-500 truncate">
                • {monthLabel}
              </span>
            </div>

            <span
              className={`text-xs px-2 py-0.5 rounded-md font-semibold shrink-0 border ${periodBadgeClass}`}
            >
              {periodBadgeLabel}
            </span>
          </div>

          {type === 'INCOME_STATEMENT' ? (
            <IncomeSummaryGrid
              incomeVal={incomeVal}
              expenseVal={expenseVal}
              netProfitVal={netProfitVal}
              marginPct={marginPct}
              baseCurrency={baseCurrency}
            />
          ) : (
            <CashFlowSummaryGrid activeMonth={activeMonth} baseCurrency={baseCurrency} />
          )}
        </div>
      </div>

      {/* 2. Collapsible Sections Accordions */}
      <div className="px-3 space-y-3">
        {type === 'INCOME_STATEMENT' ? (
          <>
            <MobileAccordionSection
              label="Ingresos"
              badgeClass="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
              count={rootIncomeAccounts.length}
              amount={incomeVal}
              baseCurrency={baseCurrency}
              isExpanded={expandedSections.has('income')}
              onToggle={() => toggleSection('income')}
              emptyText="No hay cuentas de ingresos."
            >
              {rootIncomeAccounts.map((acc) => renderAccountNode(acc, 'DEFAULT'))}
            </MobileAccordionSection>

            <MobileAccordionSection
              label="Gastos"
              badgeClass="bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
              count={rootExpenseAccounts.length}
              amount={expenseVal}
              baseCurrency={baseCurrency}
              isExpanded={expandedSections.has('expenses')}
              onToggle={() => toggleSection('expenses')}
              emptyText="No hay cuentas de gastos."
            >
              {rootExpenseAccounts.map((acc) => renderAccountNode(acc, 'DEFAULT'))}
            </MobileAccordionSection>

            <div className="bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/60 rounded-2xl p-4 shadow-xs flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Wallet className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                  Resultado Neto (P&L)
                </span>
              </div>
              <span
                className={`text-xs sm:text-sm font-bold tracking-tight tabular-nums ${
                  netProfitVal >= 0
                    ? 'text-indigo-950 dark:text-indigo-100'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatCurrency(netProfitVal, baseCurrency)}
              </span>
            </div>
          </>
        ) : (
          <>
            <MobileAccordionSection
              label="Ingresos"
              badgeClass="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20"
              count={rootIncomeAccounts.length}
              amount={activeMonth?.ingresosOperativos || 0}
              baseCurrency={baseCurrency}
              isExpanded={expandedSections.has('income')}
              onToggle={() => toggleSection('income')}
              emptyText="No hay ingresos."
            >
              {rootIncomeAccounts.map((acc) => renderAccountNode(acc, 'DEFAULT'))}
            </MobileAccordionSection>

            <MobileAccordionSection
              label="Entradas Activo / Pasivo"
              badgeClass="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20"
              count={rootAssetLiabilityInflow.length}
              amount={activeMonth?.entradasActivoPasivo || 0}
              baseCurrency={baseCurrency}
              isExpanded={expandedSections.has('assetInflow')}
              onToggle={() => toggleSection('assetInflow')}
              emptyText="No hay entradas de balance."
            >
              {rootAssetLiabilityInflow.map((acc) => renderAccountNode(acc, 'CASH_IN'))}
            </MobileAccordionSection>

            <div className="bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                  Total Entradas
                </span>
              </div>
              <span className="text-xs font-bold tracking-tight text-emerald-700 dark:text-emerald-300 tabular-nums">
                {formatCurrency(activeMonth?.totalEntradas || 0, baseCurrency)}
              </span>
            </div>

            <MobileAccordionSection
              label="Egresos"
              badgeClass="bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20"
              count={rootExpenseAccounts.length}
              amount={Math.abs(activeMonth?.egresosOperativos || 0)}
              baseCurrency={baseCurrency}
              isExpanded={expandedSections.has('expenses')}
              onToggle={() => toggleSection('expenses')}
              emptyText="No hay egresos."
            >
              {rootExpenseAccounts.map((acc) => renderAccountNode(acc, 'DEFAULT'))}
            </MobileAccordionSection>

            <MobileAccordionSection
              label="Salidas Activo / Pasivo"
              badgeClass="bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20"
              count={rootAssetLiabilityOutflow.length}
              amount={Math.abs(activeMonth?.salidasActivoPasivo || 0)}
              baseCurrency={baseCurrency}
              isExpanded={expandedSections.has('assetOutflow')}
              onToggle={() => toggleSection('assetOutflow')}
              emptyText="No hay salidas de balance."
            >
              {rootAssetLiabilityOutflow.map((acc) => renderAccountNode(acc, 'CASH_OUT'))}
            </MobileAccordionSection>

            <div className="bg-rose-50/60 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <TrendingDown className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                <span className="text-xs font-bold text-rose-900 dark:text-rose-200">
                  Total Salidas
                </span>
              </div>
              <span className="text-xs font-bold tracking-tight text-rose-700 dark:text-rose-300 tabular-nums">
                {formatCurrency(Math.abs(activeMonth?.totalSalidas || 0), baseCurrency)}
              </span>
            </div>

            <div className="bg-slate-100/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-2xl p-3.5 shadow-xs flex items-center justify-between">
              <div className="flex items-center space-x-2">
                <Wallet className="w-4 h-4 text-indigo-500" />
                <span className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Flujo Neto
                </span>
              </div>
              <span
                className={`text-xs font-bold tracking-tight tabular-nums ${
                  (activeMonth?.netFlow || 0) >= 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {(activeMonth?.netFlow || 0) > 0 ? '+' : ''}
                {formatCurrency(activeMonth?.netFlow || 0, baseCurrency)}
              </span>
            </div>

            <div className="bg-indigo-50/90 dark:bg-indigo-950/50 border-2 border-indigo-300/80 dark:border-indigo-800/80 rounded-2xl p-4 shadow-xs flex items-center justify-between">
              <div className="flex items-center space-x-1.5">
                <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span className="text-xs font-bold text-indigo-950 dark:text-indigo-100 tracking-tight">
                  Saldo Final de Caja
                </span>
              </div>
              <span
                className={`text-xs sm:text-sm font-bold tracking-tight tabular-nums ${
                  (activeMonth?.finalCash || 0) >= 0
                    ? 'text-indigo-950 dark:text-indigo-100'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {formatCurrency(activeMonth?.finalCash || 0, baseCurrency)}
              </span>
            </div>
          </>
        )}

        {/* Bottom spacer to prevent clipping by mobile navigation */}
        <div className="h-16 w-full" aria-hidden="true" />
      </div>
    </div>
  );
};
