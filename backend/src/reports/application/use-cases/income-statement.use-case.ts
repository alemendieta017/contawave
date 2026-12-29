import { Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { ReportAccountRecord, ReportsQueryPort } from '../ports/reports-query.port';

export interface IncomeStatementRow {
  accountId: string;
  name: string;
  amount: number;
}

function appendStatementRow(
  account: ReportAccountRecord,
  amount: number,
  income: IncomeStatementRow[],
  expenses: IncomeStatementRow[],
): void {
  if (account.status !== 'ACTIVE' && Math.abs(amount) < 0.0001) return;
  const row: IncomeStatementRow = { accountId: account.id, name: account.name, amount };
  if (account.type === 'INCOME') {
    income.push(row);
  } else if (account.type === 'EXPENSE') {
    expenses.push(row);
  }
}

@Injectable()
export class IncomeStatementUseCase {
  constructor(private readonly reportsQuery: ReportsQueryPort) {}

  async execute(userId: string, periodId: string, mode: 'real' | 'projected' = 'real') {
    const period = await this.reportsQuery.findPeriodByIdOrName(userId, periodId);
    if (!period) {
      throw new EntityNotFoundException('Period not found');
    }

    const accounts = await this.reportsQuery.findUserAccounts(userId, ['INCOME', 'EXPENSE']);
    const income: IncomeStatementRow[] = [];
    const expenses: IncomeStatementRow[] = [];

    if (mode === 'projected') {
      await this.populateProjected(userId, period.id, accounts, income, expenses);
    } else {
      await this.populateReal(period.id, accounts, income, expenses);
    }

    income.sort((a, b) => a.name.localeCompare(b.name));
    expenses.sort((a, b) => a.name.localeCompare(b.name));

    const totalIncome = Number(income.reduce((sum, item) => sum + item.amount, 0).toFixed(4));
    const totalExpenses = Number(expenses.reduce((sum, item) => sum + item.amount, 0).toFixed(4));
    const netProfit = Number((totalIncome - totalExpenses).toFixed(4));

    return {
      period: period.name,
      mode,
      income,
      expenses,
      totalIncome,
      totalExpenses,
      netProfit,
    };
  }

  private async populateProjected(
    userId: string,
    periodId: string,
    accounts: ReportAccountRecord[],
    income: IncomeStatementRow[],
    expenses: IncomeStatementRow[],
  ): Promise<void> {
    const budgetItems = await this.reportsQuery.findBudgetItemsForPeriod(userId, periodId);
    const budgetMap = new Map<string, number>();
    for (const item of budgetItems) {
      budgetMap.set(
        item.accountId,
        (budgetMap.get(item.accountId) ?? 0) + Number(item.amount || 0),
      );
    }
    for (const account of accounts) {
      appendStatementRow(account, budgetMap.get(account.id) ?? 0, income, expenses);
    }
  }

  private async populateReal(
    periodId: string,
    accounts: ReportAccountRecord[],
    income: IncomeStatementRow[],
    expenses: IncomeStatementRow[],
  ): Promise<void> {
    const balances = await this.reportsQuery.findAccountPeriodBalances(periodId);
    const balanceMap = new Map(
      balances.map((bal) => [
        bal.accountId,
        { totalDebits: Number(bal.totalDebits), totalCredits: Number(bal.totalCredits) },
      ]),
    );
    for (const account of accounts) {
      const bal = balanceMap.get(account.id) ?? { totalDebits: 0, totalCredits: 0 };
      const amount =
        account.type === 'INCOME'
          ? bal.totalCredits - bal.totalDebits
          : bal.totalDebits - bal.totalCredits;
      appendStatementRow(account, amount, income, expenses);
    }
  }
}
