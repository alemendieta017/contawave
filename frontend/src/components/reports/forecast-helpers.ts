import type { VirtualContactSubRow } from '@sistema-contable/shared';

export type ForecastReportType = 'CASH_FLOW' | 'INCOME_STATEMENT';
export type ForecastFlowFilter = 'CASH_IN' | 'CASH_OUT' | 'DEFAULT';

export interface AccountForecastItem {
  accountId: string;
  accountName: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  systemRole?: string | null;
  parentId: string | null;
  values: { [periodId: string]: number };
  inflowValues?: { [periodId: string]: number };
  outflowValues?: { [periodId: string]: number };
  contactBreakdown?: VirtualContactSubRow[];
}

export interface MonthForecastItem {
  periodId: string;
  periodName: string;
  status?: string;
  isReal: boolean;
  isCurrent?: boolean;
  periodStatus?: 'REAL' | 'ACTUAL' | 'PROYECTADO';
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

export function getPeriodBadgeMeta(month?: MonthForecastItem): {
  badgeClass: string;
  badgeLabel: string;
} {
  const status =
    month?.periodStatus ?? (month?.isReal ? 'REAL' : month?.isCurrent ? 'ACTUAL' : 'PROYECTADO');
  const badgeClass =
    status === 'REAL'
      ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
      : status === 'ACTUAL'
        ? 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30'
        : 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/30';
  const badgeLabel = status === 'REAL' ? 'Real' : status === 'ACTUAL' ? 'Actual' : 'Proyectado';
  return { badgeClass, badgeLabel };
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

export function getSubtreeValue(
  accounts: AccountForecastItem[],
  accId: string,
  periodId: string,
  flowFilter: ForecastFlowFilter,
): number {
  const acc = accounts.find((a) => a.accountId === accId);
  if (!acc) return 0;

  let val = acc.values[periodId] || 0;

  if (flowFilter === 'CASH_IN') {
    if (acc.systemRole === 'ACCOUNTS_PAYABLE') return 0;
    if (acc.accountType === 'ASSET' || acc.accountType === 'LIABILITY') {
      val = acc.inflowValues !== undefined ? acc.inflowValues[periodId] || 0 : val > 0 ? val : 0;
    }
  } else if (flowFilter === 'CASH_OUT') {
    if (acc.systemRole === 'ACCOUNTS_RECEIVABLE') return 0;
    if (acc.accountType === 'ASSET' || acc.accountType === 'LIABILITY') {
      val =
        acc.outflowValues !== undefined
          ? Math.abs(acc.outflowValues[periodId] || 0)
          : val < 0
            ? Math.abs(val)
            : 0;
    }
  }

  const children = accounts.filter((a) => a.parentId === accId);
  let childrenSum = 0;
  children.forEach((child) => {
    childrenSum += getSubtreeValue(accounts, child.accountId, periodId, flowFilter);
  });

  return val + childrenSum;
}
