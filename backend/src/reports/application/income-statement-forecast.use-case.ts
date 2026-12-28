import { Injectable, Optional } from '@nestjs/common';
import { ScheduledCashFlowItem } from '@sistema-contable/shared';
import { LoanCashFlowAdapter } from '../../loans/application/loan-cash-flow.adapter';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { resolveForecastPeriods } from './forecast-periods.helper';
import { ReportsQueryPort } from './ports/reports-query.port';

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
      const { periods, fiscalYearName, todayStr } = await resolveForecastPeriods(
        this.reportsQuery,
        {
          userId,
          fiscalYearId,
          rolling,
          currentDate,
          monthsCount,
          reuseStartPeriodOnFirstMonth: true,
        },
      );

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
