import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { ReportPeriodRecord, ReportsQueryPort } from '../ports/reports-query.port';

type ForecastPeriod = ReportPeriodRecord & { __isSynthetic?: boolean };

export interface ResolveForecastPeriodsOptions {
  userId: string;
  fiscalYearId?: string;
  rolling: boolean;
  currentDate?: Date;
  monthsCount: number;
  reuseStartPeriodOnFirstMonth?: boolean;
  readOnlyCalendarPeriods?: boolean;
}

export interface ResolvedForecastPeriods {
  periods: ForecastPeriod[];
  fiscalYearName: string;
  todayStr: string;
}

export function formatIsoDate(date: Date): string {
  const year = date.getFullYear();
  const monthStr = String(date.getMonth() + 1).padStart(2, '0');
  const dayStr = String(date.getDate()).padStart(2, '0');
  return `${year}-${monthStr}-${dayStr}`;
}

function buildSyntheticPeriod(
  userId: string,
  year: number,
  month: number,
  status: 'OPEN' | 'PLANNING',
): ForecastPeriod {
  const name = `${year}-${String(month).padStart(2, '0')}`;
  const startDate = `${name}-01`;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const endDate = `${name}-${String(lastDay).padStart(2, '0')}`;
  return { id: `p-${name}`, name, startDate, endDate, status, userId, __isSynthetic: true };
}

async function resolveRollingStartPeriod(
  reportsQuery: ReportsQueryPort,
  userId: string,
  fiscalYearId: string | undefined,
  currentDate: Date | undefined,
): Promise<{ startPeriod: ForecastPeriod; fiscalYearName: string }> {
  if (fiscalYearId && /^\d{4}-(0[1-9]|1[0-2])$/.test(fiscalYearId)) {
    const existing = await reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
    if (existing) return { startPeriod: existing, fiscalYearName: '' };
    const [y, m] = fiscalYearId.split('-').map(Number);
    return { startPeriod: buildSyntheticPeriod(userId, y, m, 'OPEN'), fiscalYearName: '' };
  }

  const lastClosedPeriod = await reportsQuery.findLatestClosedPeriod(userId);
  if (lastClosedPeriod) {
    return { startPeriod: lastClosedPeriod, fiscalYearName: '' };
  }

  if (fiscalYearId) {
    const found = await reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
    if (!found) {
      throw new EntityNotFoundException('Fiscal year not found');
    }
    return { startPeriod: found, fiscalYearName: found.name || '' };
  }

  const userPeriods = (await reportsQuery.findAllPeriodsOrdered(userId)) || [];
  if (userPeriods[0]) {
    return { startPeriod: userPeriods[0], fiscalYearName: userPeriods[0].name || '' };
  }

  const refDate = currentDate || new Date();
  return {
    startPeriod: buildSyntheticPeriod(
      userId,
      refDate.getFullYear(),
      refDate.getMonth() + 1,
      'OPEN',
    ),
    fiscalYearName: '',
  };
}

function extractStartYearMonth(startDate?: string): { startYear: number; startMonthVal: number } {
  const match = startDate?.match(/^(\d{4})-(\d{2})/);
  if (match) {
    return { startYear: Number(match[1]), startMonthVal: Number(match[2]) };
  }
  return { startYear: new Date().getFullYear(), startMonthVal: 1 };
}

async function resolveRollingPeriods(
  reportsQuery: ReportsQueryPort,
  options: ResolveForecastPeriodsOptions,
): Promise<{ periods: ForecastPeriod[]; fiscalYearName: string }> {
  const {
    userId,
    fiscalYearId,
    currentDate,
    monthsCount,
    reuseStartPeriodOnFirstMonth = false,
  } = options;
  const { startPeriod, fiscalYearName: initialName } = await resolveRollingStartPeriod(
    reportsQuery,
    userId,
    fiscalYearId,
    currentDate,
  );
  const { startYear, startMonthVal } = extractStartYearMonth(startPeriod.startDate);

  const rollingPeriods: ForecastPeriod[] = [];
  for (let i = 0; i < monthsCount; i++) {
    if (reuseStartPeriodOnFirstMonth && i === 0) {
      rollingPeriods.push(startPeriod);
      continue;
    }

    const y = startYear + Math.floor((startMonthVal - 1 + i) / 12);
    const m = ((startMonthVal - 1 + i) % 12) + 1;
    const pName = `${y}-${String(m).padStart(2, '0')}`;
    const pStart = `${pName}-01`;
    const found = await reportsQuery.findPeriodByStartOrName(userId, pStart, pName);

    if (found) {
      rollingPeriods.push(found);
    } else if (i === 0) {
      rollingPeriods.push(startPeriod);
    } else {
      rollingPeriods.push(buildSyntheticPeriod(userId, y, m, 'PLANNING'));
    }
  }

  return {
    periods: rollingPeriods,
    fiscalYearName: initialName || `Rolling ${monthsCount}M (${startPeriod.name})`,
  };
}

async function resolveCalendarYearPeriods(
  reportsQuery: ReportsQueryPort,
  userId: string,
  fiscalYearId?: string,
  readOnlyCalendarPeriods = false,
): Promise<{ periods: ForecastPeriod[]; fiscalYearName: string }> {
  let targetYear = new Date().getFullYear();

  if (fiscalYearId) {
    const directMatch = fiscalYearId.match(/^(\d{4})/);
    if (directMatch) {
      targetYear = parseInt(directMatch[1], 10);
    } else {
      const found = await reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
      if (!found) {
        throw new EntityNotFoundException('Period or fiscal year not found');
      }
      const startMatch = found.startDate?.match(/^(\d{4})/);
      if (startMatch) {
        targetYear = parseInt(startMatch[1], 10);
      }
    }
  }

  const periodNames = Array.from(
    { length: 12 },
    (_, i) => `${targetYear}-${String(i + 1).padStart(2, '0')}`,
  );
  if (readOnlyCalendarPeriods) {
    const existingPeriods = (await reportsQuery.findPeriodsByIdsOrNames(userId, periodNames)) || [];
    const existingByName = new Map<string, ReportPeriodRecord>();
    for (const p of existingPeriods) {
      existingByName.set(p.name, p);
    }
    const periods: ForecastPeriod[] = Array.from({ length: 12 }, (_, i) => {
      const month = i + 1;
      const pName = `${targetYear}-${String(month).padStart(2, '0')}`;
      return (
        existingByName.get(pName) ?? buildSyntheticPeriod(userId, targetYear, month, 'PLANNING')
      );
    });
    return { periods, fiscalYearName: `Año Calendario ${targetYear}` };
  }

  const periods = await reportsQuery.ensureMonthlyPeriods(userId, periodNames);
  return { periods, fiscalYearName: `Año Calendario ${targetYear}` };
}

export async function resolveForecastPeriods(
  reportsQuery: ReportsQueryPort,
  options: ResolveForecastPeriodsOptions,
): Promise<ResolvedForecastPeriods> {
  const result = options.rolling
    ? await resolveRollingPeriods(reportsQuery, options)
    : await resolveCalendarYearPeriods(
        reportsQuery,
        options.userId,
        options.fiscalYearId,
        options.readOnlyCalendarPeriods,
      );

  return {
    periods: result.periods,
    fiscalYearName: result.fiscalYearName,
    todayStr: formatIsoDate(options.currentDate || new Date()),
  };
}
