import type {
  CashFlowAccountForecast,
  ForecastPeriodStatus,
  VirtualContactSubRow,
} from '@sistema-contable/shared';

export type ForecastReportType = 'CASH_FLOW' | 'INCOME_STATEMENT';
export type ForecastFlowFilter = 'CASH_IN' | 'CASH_OUT' | 'DEFAULT';

export type AccountForecastItem = Omit<
  CashFlowAccountForecast,
  'inflowValues' | 'outflowValues'
> & {
  inflowValues?: Record<string, number>;
  outflowValues?: Record<string, number>;
};

export interface MonthForecastItem {
  periodId: string;
  periodName: string;
  status?: string;
  isReal: boolean;
  isCurrent?: boolean;
  periodStatus?: ForecastPeriodStatus;
  // Cash flow fields
  initialCash?: number;
  ingresosOperativos?: number;
  entradasActivoPasivo?: number;
  totalEntradas?: number;
  egresosOperativos?: number;
  salidasActivoPasivo?: number;
  totalSalidas?: number;
  netFlow?: number;
  finalCash?: number;
  // Income statement fields
  income?: number;
  expense?: number;
  netProfit?: number;
}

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
];

const SPANISH_MONTHS_SHORT = [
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

export function getSpanishMonthName(yearMonth: string): string {
  const match = yearMonth.match(/^(\d{4})-(\d{2})/);
  if (!match) return yearMonth;
  const year = match[1];
  const monthIdx = parseInt(match[2], 10) - 1;
  return `${SPANISH_MONTHS[monthIdx] || ''} ${year}`;
}

export function formatMonthHeader(periodName: string): { label: string; year: string } {
  const match = periodName.match(/^(\d{4})-(\d{2})/);
  if (!match) return { label: periodName, year: '' };
  const year = match[1];
  const monthIdx = parseInt(match[2], 10) - 1;
  const label = SPANISH_MONTHS_SHORT[monthIdx] || periodName;
  return { label, year };
}

const PERIOD_BADGE_META: Record<ForecastPeriodStatus, { badgeClass: string; badgeLabel: string }> =
  {
    REAL: {
      badgeClass: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
      badgeLabel: 'Real',
    },
    ACTUAL: {
      badgeClass: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30',
      badgeLabel: 'Actual',
    },
    PROYECTADO: {
      badgeClass: 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30',
      badgeLabel: 'Proyectado',
    },
  };

function resolvePeriodStatus(month?: MonthForecastItem): ForecastPeriodStatus {
  if (month?.periodStatus) return month.periodStatus;
  if (month?.isReal) return 'REAL';
  if (month?.isCurrent) return 'ACTUAL';
  return 'PROYECTADO';
}

export function getPeriodBadgeMeta(month?: MonthForecastItem): {
  badgeClass: string;
  badgeLabel: string;
} {
  return PERIOD_BADGE_META[resolvePeriodStatus(month)];
}

export function hasAccountChildren(accounts: AccountForecastItem[], accId: string): boolean {
  return accounts.some((a) => a.parentId === accId);
}

export function getAccountDepth(accounts: AccountForecastItem[], acc: AccountForecastItem): number {
  let depth = 0;
  let parentId = acc.parentId;
  while (parentId) {
    depth++;
    const parent = accounts.find((a) => a.accountId === parentId);
    parentId = parent ? parent.parentId : null;
  }
  return depth;
}

export function getContactSubRows(
  acc: AccountForecastItem,
  flowFilter: ForecastFlowFilter,
  periodIds: string[],
): VirtualContactSubRow[] {
  const raw = acc.contactBreakdown ?? [];
  if (raw.length === 0) return [];
  if (flowFilter === 'CASH_IN' && acc.systemRole === 'ACCOUNTS_PAYABLE') return [];
  if (flowFilter === 'CASH_OUT' && acc.systemRole === 'ACCOUNTS_RECEIVABLE') return [];
  return raw.filter((sub) => {
    if (sub.valuesByPeriod) {
      return periodIds.some((periodId) => Math.abs(sub.valuesByPeriod?.[periodId] ?? 0) !== 0);
    }
    return Math.abs(sub.amount ?? 0) !== 0;
  });
}

function resolveBalanceInflow(acc: AccountForecastItem, periodId: string, rawVal: number): number {
  if (acc.inflowValues !== undefined) return acc.inflowValues[periodId] || 0;
  return Math.max(0, rawVal);
}

function resolveBalanceOutflow(acc: AccountForecastItem, periodId: string, rawVal: number): number {
  if (acc.outflowValues !== undefined) return Math.abs(acc.outflowValues[periodId] || 0);
  return rawVal < 0 ? Math.abs(rawVal) : 0;
}

function resolveAccountFlowValue(
  acc: AccountForecastItem,
  periodId: string,
  flowFilter: ForecastFlowFilter,
): number | null {
  const rawVal = acc.values[periodId] || 0;
  const isBalanceAccount = acc.accountType === 'ASSET' || acc.accountType === 'LIABILITY';

  if (flowFilter === 'CASH_IN') {
    if (acc.systemRole === 'ACCOUNTS_PAYABLE') return null;
    return isBalanceAccount ? resolveBalanceInflow(acc, periodId, rawVal) : rawVal;
  }

  if (flowFilter === 'CASH_OUT') {
    if (acc.systemRole === 'ACCOUNTS_RECEIVABLE') return null;
    return isBalanceAccount ? resolveBalanceOutflow(acc, periodId, rawVal) : rawVal;
  }

  return rawVal;
}

export function getSubtreeValue(
  accounts: AccountForecastItem[],
  accId: string,
  periodId: string,
  flowFilter: ForecastFlowFilter,
): number {
  const acc = accounts.find((a) => a.accountId === accId);
  if (!acc) return 0;

  const val = resolveAccountFlowValue(acc, periodId, flowFilter);
  if (val === null) return 0;

  const children = accounts.filter((a) => a.parentId === accId);
  const childrenSum = children.reduce(
    (sum, child) => sum + getSubtreeValue(accounts, child.accountId, periodId, flowFilter),
    0,
  );

  return val + childrenSum;
}
