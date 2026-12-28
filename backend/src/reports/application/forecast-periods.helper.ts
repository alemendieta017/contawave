import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { ReportPeriodRecord, ReportsQueryPort } from './ports/reports-query.port';

export type ForecastPeriod = ReportPeriodRecord & { __isSynthetic?: boolean };

export interface ResolveForecastPeriodsOptions {
  userId: string;
  fiscalYearId?: string;
  rolling: boolean;
  currentDate?: Date;
  monthsCount: number;
  reuseStartPeriodOnFirstMonth?: boolean;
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

export async function resolveForecastPeriods(
  reportsQuery: ReportsQueryPort,
  options: ResolveForecastPeriodsOptions,
): Promise<ResolvedForecastPeriods> {
  const {
    userId,
    fiscalYearId,
    rolling,
    currentDate,
    monthsCount,
    reuseStartPeriodOnFirstMonth = false,
  } = options;

  let periods: ForecastPeriod[] = [];
  let fiscalYearName = '';

  if (rolling) {
    const lastClosedPeriod = await reportsQuery.findLatestClosedPeriod(userId);
    let startPeriod: ForecastPeriod | null = null;

    if (fiscalYearId && /^\d{4}-(0[1-9]|1[0-2])$/.test(fiscalYearId)) {
      startPeriod = await reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
      if (!startPeriod) {
        const [y, m] = fiscalYearId.split('-').map(Number);
        const pStart = `${y}-${String(m).padStart(2, '0')}-01`;
        const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
        const pEnd = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        startPeriod = {
          id: `p-${fiscalYearId}`,
          name: fiscalYearId,
          startDate: pStart,
          endDate: pEnd,
          status: 'OPEN',
          userId,
          __isSynthetic: true,
        };
      }
    } else if (lastClosedPeriod) {
      startPeriod = lastClosedPeriod;
    } else if (fiscalYearId) {
      const found = await reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
      if (!found) {
        throw new EntityNotFoundException('Fiscal year not found');
      }
      startPeriod = found;
      fiscalYearName = found.name || '';
    } else {
      const userPeriods = (await reportsQuery.findAllPeriodsOrdered(userId)) || [];
      startPeriod = userPeriods[0] || null;
      fiscalYearName = startPeriod?.name || '';
    }

    if (!startPeriod) {
      const refDate = currentDate || new Date();
      const currentMonth = `${refDate.getFullYear()}-${String(refDate.getMonth() + 1).padStart(2, '0')}`;
      const [y, m] = currentMonth.split('-').map(Number);
      startPeriod = {
        id: `p-${currentMonth}`,
        name: currentMonth,
        startDate: `${currentMonth}-01`,
        endDate: `${currentMonth}-${new Date(Date.UTC(y, m, 0)).getUTCDate()}`,
        status: 'OPEN',
        userId,
        __isSynthetic: true,
      };
    }

    let startYear = new Date().getFullYear();
    let startMonthVal = 1;
    if (startPeriod.startDate) {
      const match = startPeriod.startDate.match(/^(\d{4})-(\d{2})/);
      if (match) {
        startYear = Number(match[1]);
        startMonthVal = Number(match[2]);
      }
    }

    const rollingPeriods: ForecastPeriod[] = [];
    for (let i = 0; i < monthsCount; i++) {
      const y = startYear + Math.floor((startMonthVal - 1 + i) / 12);
      const m = ((startMonthVal - 1 + i) % 12) + 1;
      const pName = `${y}-${String(m).padStart(2, '0')}`;
      const pStart = `${y}-${String(m).padStart(2, '0')}-01`;
      const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
      const pEnd = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

      if (reuseStartPeriodOnFirstMonth && i === 0 && startPeriod) {
        rollingPeriods.push(startPeriod);
        continue;
      }

      let period: ForecastPeriod | null = await reportsQuery.findPeriodByStartOrName(
        userId,
        pStart,
        pName,
      );

      if (!period && i === 0 && startPeriod) {
        period = startPeriod;
      }

      if (!period) {
        period = {
          id: `p-${pName}`,
          name: pName,
          startDate: pStart,
          endDate: pEnd,
          status: 'PLANNING',
          userId,
          __isSynthetic: true,
        };
      }

      rollingPeriods.push(period);
    }

    periods = rollingPeriods;
    if (!fiscalYearName) {
      fiscalYearName = `Rolling ${monthsCount}M (${startPeriod.name})`;
    }
  } else {
    let targetYear = new Date().getFullYear();

    if (fiscalYearId) {
      if (/^\d{4}/.test(fiscalYearId)) {
        const match = fiscalYearId.match(/^(\d{4})/);
        if (match) {
          targetYear = parseInt(match[1], 10);
        }
      } else {
        const found = await reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
        if (!found) {
          throw new EntityNotFoundException('Period or fiscal year not found');
        }
        if (found.startDate) {
          const match = found.startDate.match(/^(\d{4})/);
          if (match) {
            targetYear = parseInt(match[1], 10);
          }
        }
      }
    }

    fiscalYearName = `Año Calendario ${targetYear}`;
    const periodNames = Array.from(
      { length: 12 },
      (_, i) => `${targetYear}-${String(i + 1).padStart(2, '0')}`,
    );
    periods = await reportsQuery.ensureMonthlyPeriods(userId, periodNames);
  }

  return {
    periods,
    fiscalYearName,
    todayStr: formatIsoDate(currentDate || new Date()),
  };
}
