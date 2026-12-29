import { Injectable, Optional } from '@nestjs/common';
import { ScheduledCashFlowItem } from '@sistema-contable/shared';
import { LoanCashFlowAdapter } from '../../../loans/application/adapters/loan-cash-flow.adapter';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { resolveForecastPeriods } from '../helpers/forecast-periods.helper';
import { ReportsQueryPort } from '../ports/reports-query.port';

export interface ForecastAccountEntry {
  accountId: string;
  accountName: string;
  accountType: 'INCOME' | 'EXPENSE' | 'ASSET' | 'LIABILITY' | 'EQUITY';
  parentId: string | null;
  values: { [periodId: string]: number };
}

function indexLoanExpensesByPeriod(
  scheduledLoanItems: ScheduledCashFlowItem[],
  accountsMap: Map<string, ForecastAccountEntry>,
): Map<string, Map<string, number>> {
  const result = new Map<string, Map<string, number>>();
  for (const item of scheduledLoanItems) {
    if (item.sourceType !== 'LOAN' || item.direction !== 'OUTFLOW') continue;
    const accForecast = accountsMap.get(item.categoryAccountId);
    if (!accForecast || accForecast.accountType !== 'EXPENSE') continue;
    const pName = item.periodName || item.dueDate.substring(0, 7);
    let accMap = result.get(pName);
    if (!accMap) {
      accMap = new Map<string, number>();
      result.set(pName, accMap);
    }
    accMap.set(item.categoryAccountId, (accMap.get(item.categoryAccountId) || 0) + item.amount);
  }
  return result;
}

function applyLoanExpensesForPeriod(
  periodId: string,
  scheduledPeriodMap: Map<string, number> | undefined,
  accountsMap: Map<string, ForecastAccountEntry>,
  mode: 'add' | 'max',
): number {
  if (!scheduledPeriodMap) return 0;
  let addedExpense = 0;
  for (const [accId, scheduledAmt] of scheduledPeriodMap.entries()) {
    const accForecast = accountsMap.get(accId);
    if (!accForecast || scheduledAmt <= 0) continue;
    if (mode === 'add') {
      accForecast.values[periodId] = (accForecast.values[periodId] || 0) + scheduledAmt;
      addedExpense += scheduledAmt;
    } else {
      const prevVal = accForecast.values[periodId] || 0;
      const nextVal = Math.max(prevVal, scheduledAmt);
      if (nextVal > prevVal) {
        addedExpense += nextVal - prevVal;
        accForecast.values[periodId] = nextVal;
      }
    }
  }
  return addedExpense;
}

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
      const accountsMap = new Map<string, ForecastAccountEntry>();
      for (const acc of accountsList) {
        if (acc.type !== 'INCOME' && acc.type !== 'EXPENSE') continue;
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
      const loanExpenseByPeriodAccount = indexLoanExpensesByPeriod(scheduledLoanItems, accountsMap);

      const months = [];
      for (const period of periods) {
        const isReal = period.startDate <= todayStr;
        const isCurrentMonth = isReal && todayStr <= period.endDate;
        const totals = isReal
          ? await this.computeRealPeriodTotals(
              period,
              isCurrentMonth,
              accountsMap,
              loanExpenseByPeriodAccount.get(period.name),
            )
          : await this.computeProjectedPeriodTotals(
              userId,
              period,
              accountsMap,
              loanExpenseByPeriodAccount.get(period.name),
            );

        for (const accForecast of accountsMap.values()) {
          if (accForecast.values[period.id] === undefined) {
            accForecast.values[period.id] = 0;
          }
        }

        months.push({
          periodId: period.id,
          periodName: period.name,
          status: period.status,
          income: totals.income,
          expense: totals.expense,
          netProfit: totals.income - totals.expense,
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

  private async computeRealPeriodTotals(
    period: { id: string; __isSynthetic?: boolean },
    isCurrentMonth: boolean,
    accountsMap: Map<string, ForecastAccountEntry>,
    scheduledPeriodMap: Map<string, number> | undefined,
  ): Promise<{ income: number; expense: number }> {
    const balances = period.__isSynthetic
      ? []
      : (await this.reportsQuery.findAccountPeriodBalancesWithAccounts(period.id)) || [];

    let income = 0;
    let expense = 0;
    for (const bal of balances) {
      if (!bal?.account) continue;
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
      const accForecast = accountsMap.get(bal.account.id);
      if (accForecast) {
        accForecast.values[period.id] = change;
      }
    }

    if (isCurrentMonth) {
      expense += applyLoanExpensesForPeriod(period.id, scheduledPeriodMap, accountsMap, 'add');
    }
    return { income, expense };
  }

  private async computeProjectedPeriodTotals(
    userId: string,
    period: { id: string; __isSynthetic?: boolean },
    accountsMap: Map<string, ForecastAccountEntry>,
    scheduledPeriodMap: Map<string, number> | undefined,
  ): Promise<{ income: number; expense: number }> {
    const budgetItems = period.__isSynthetic
      ? []
      : (await this.reportsQuery.findBudgetItemsForPeriod(userId, period.id)) || [];

    let income = 0;
    let expense = 0;
    for (const item of budgetItems) {
      if (!item.account) continue;
      const amount = Number(item.amount || 0);
      if (item.account.type === 'INCOME') income += amount;
      else if (item.account.type === 'EXPENSE') expense += amount;

      const accForecast = accountsMap.get(item.accountId);
      if (accForecast) {
        accForecast.values[period.id] = amount;
      }
    }

    expense += applyLoanExpensesForPeriod(period.id, scheduledPeriodMap, accountsMap, 'max');
    return { income, expense };
  }
}
