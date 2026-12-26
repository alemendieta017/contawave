import { Injectable, Optional } from '@nestjs/common';
import { ScheduledCashFlowItem } from '@sistema-contable/shared';
import { LoanCashFlowAdapter } from '../../loans/application/loan-cash-flow.adapter';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { ReportPeriodRecord, ReportsQueryPort } from './ports/reports-query.port';

type ForecastPeriod = ReportPeriodRecord & { __isSynthetic?: boolean };

@Injectable()
export class IncomeStatementForecastUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly reportsQuery: ReportsQueryPort,
    @Optional()
    private readonly loanCashFlowAdapter?: LoanCashFlowAdapter,
  ) {}

  async execute(
    userId: string,
    fiscalYearId?: string,
    rolling: boolean = true,
    currentDate?: Date,
    monthsCount: number = 12,
  ) {
    return this.txManager.runInTransaction(async () => {
      let periods: ForecastPeriod[] = [];
      let fiscalYearName = '';

      if (rolling) {
        const lastClosedPeriod = await this.reportsQuery.findLatestClosedPeriod(userId);

        let startPeriod: ForecastPeriod | null = null;

        if (fiscalYearId && /^\d{4}-(0[1-9]|1[0-2])$/.test(fiscalYearId)) {
          startPeriod = await this.reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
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
          const found = await this.reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
          if (!found) {
            throw new EntityNotFoundException('Fiscal year not found');
          }
          startPeriod = found;
          fiscalYearName = found.name || '';
        } else {
          const userPeriods = (await this.reportsQuery.findAllPeriodsOrdered(userId)) || [];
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

          if (i === 0 && startPeriod) {
            rollingPeriods.push(startPeriod);
            continue;
          }

          let period: ForecastPeriod | null = await this.reportsQuery.findPeriodByStartOrName(
            userId,
            pStart,
            pName,
          );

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
        // Año Calendario: 12 months of the calendar year (YYYY-01 to YYYY-12)
        let targetYear = new Date().getFullYear();

        if (fiscalYearId) {
          if (/^\d{4}/.test(fiscalYearId)) {
            const match = fiscalYearId.match(/^(\d{4})/);
            if (match) {
              targetYear = parseInt(match[1], 10);
            }
          } else {
            const found = await this.reportsQuery.findPeriodByIdOrName(userId, fiscalYearId);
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
        periods = await this.reportsQuery.ensureMonthlyPeriods(userId, periodNames);
      }

      const now = currentDate || new Date();
      const year = now.getFullYear();
      const monthStr = String(now.getMonth() + 1).padStart(2, '0');
      const dayStr = String(now.getDate()).padStart(2, '0');
      const todayStr = `${year}-${monthStr}-${dayStr}`;

      const accountsList = (await this.reportsQuery.findUserAccounts(userId)) || [];
      const eligibleAccounts = accountsList.filter(
        (acc) => acc.type === 'INCOME' || acc.type === 'EXPENSE',
      );

      const accountsMap = new Map<
        string,
        {
          accountId: string;
          accountName: string;
          accountType: 'INCOME' | 'EXPENSE' | 'ASSET' | 'LIABILITY' | 'EQUITY';
          parentId: string | null;
          values: { [periodId: string]: number };
        }
      >();

      for (const acc of eligibleAccounts) {
        accountsMap.set(acc.id, {
          accountId: acc.id,
          accountName: acc.name,
          accountType: acc.type,
          parentId: acc.parentId || null,
          values: {},
        });
      }

      const scheduledLoanItems: ScheduledCashFlowItem[] =
        this.loanCashFlowAdapter && periods.length > 0
          ? (await this.loanCashFlowAdapter.getScheduledCashFlowItems(
              userId,
              String(periods[0].startDate),
              String(periods[periods.length - 1].endDate),
            )) || []
          : [];

      const loanExpenseByPeriodAccount = new Map<string, Map<string, number>>();
      for (const item of scheduledLoanItems) {
        if (item.sourceType !== 'LOAN' || item.direction !== 'OUTFLOW') continue;
        const accForecast = accountsMap.get(item.categoryAccountId);
        if (!accForecast || accForecast.accountType !== 'EXPENSE') continue;
        const pName = item.periodName || item.dueDate.substring(0, 7);
        let accMap = loanExpenseByPeriodAccount.get(pName);
        if (!accMap) {
          accMap = new Map<string, number>();
          loanExpenseByPeriodAccount.set(pName, accMap);
        }
        accMap.set(item.categoryAccountId, (accMap.get(item.categoryAccountId) || 0) + item.amount);
      }

      const months = [];

      for (const period of periods) {
        const isReal = period.startDate <= todayStr;
        const isCurrentMonth = period.startDate <= todayStr && todayStr <= period.endDate;

        let income = 0;
        let expense = 0;

        if (isReal) {
          const balances = period.__isSynthetic
            ? []
            : (await this.reportsQuery.findAccountPeriodBalancesWithAccounts(period.id)) || [];

          for (const bal of balances) {
            if (!bal?.account) continue;
            const accId = bal.account.id;
            const credits = Number(bal.totalCredits || 0);
            const debits = Number(bal.totalDebits || 0);

            let change = 0;
            if (bal.account.type === 'INCOME') {
              change = credits - debits;
              income += change;
            } else if (bal.account.type === 'EXPENSE') {
              change = debits - credits;
              expense += change;
            }

            const accForecast = accountsMap.get(accId);
            if (accForecast) {
              accForecast.values[period.id] = change;
            }
          }

          if (isCurrentMonth) {
            const scheduledPeriodMap = loanExpenseByPeriodAccount.get(period.name);
            if (scheduledPeriodMap) {
              for (const [accId, scheduledAmt] of scheduledPeriodMap.entries()) {
                const accForecast = accountsMap.get(accId);
                if (!accForecast || scheduledAmt <= 0) continue;
                accForecast.values[period.id] = (accForecast.values[period.id] || 0) + scheduledAmt;
                expense += scheduledAmt;
              }
            }
          }
        } else {
          const budgetItems = period.__isSynthetic
            ? []
            : (await this.reportsQuery.findBudgetItemsForPeriod(userId, period.id)) || [];

          for (const item of budgetItems) {
            if (!item.account) continue;
            const accId = item.accountId;
            const amount = Number(item.amount || 0);

            if (item.account.type === 'INCOME') {
              income += amount;
            } else if (item.account.type === 'EXPENSE') {
              expense += amount;
            }

            const accForecast = accountsMap.get(accId);
            if (accForecast) {
              accForecast.values[period.id] = amount;
            }
          }

          const scheduledPeriodMap = loanExpenseByPeriodAccount.get(period.name);
          if (scheduledPeriodMap) {
            for (const [accId, scheduledAmt] of scheduledPeriodMap.entries()) {
              const accForecast = accountsMap.get(accId);
              if (!accForecast || scheduledAmt <= 0) continue;
              const prevVal = accForecast.values[period.id] || 0;
              const nextVal = Math.max(prevVal, scheduledAmt);
              if (nextVal > prevVal) {
                expense += nextVal - prevVal;
                accForecast.values[period.id] = nextVal;
              }
            }
          }
        }

        // Fill remaining eligible accounts with 0 for this period
        for (const accForecast of accountsMap.values()) {
          if (accForecast.values[period.id] === undefined) {
            accForecast.values[period.id] = 0;
          }
        }

        months.push({
          periodId: period.id,
          periodName: period.name,
          status: period.status,
          income,
          expense,
          netProfit: income - expense,
          isReal,
        });
      }

      return {
        fiscalYearName,
        periodRange: fiscalYearName,
        months,
        accounts: Array.from(accountsMap.values()),
      };
    });
  }
}
