import { Injectable } from '@nestjs/common';
import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { ReportsQueryPort } from './ports/reports-query.port';

@Injectable()
export class IncomeStatementUseCase {
  constructor(private readonly reportsQuery: ReportsQueryPort) {}

  async execute(userId: string, periodId: string, mode: 'real' | 'projected' = 'real') {
    // 1. Fetch period and verify ownership
    const period = await this.reportsQuery.findPeriodByIdOrName(userId, periodId);

    if (!period) {
      throw new EntityNotFoundException('Period not found');
    }

    // 2. Fetch all INCOME and EXPENSE accounts for the user
    const accounts = await this.reportsQuery.findUserAccounts(userId, ['INCOME', 'EXPENSE']);

    const income: { accountId: string; name: string; amount: number }[] = [];
    const expenses: { accountId: string; name: string; amount: number }[] = [];

    if (mode === 'projected') {
      const budgetItems = await this.reportsQuery.findBudgetItemsForPeriod(userId, period.id);

      const budgetMap = new Map<string, number>();
      for (const item of budgetItems) {
        const cur = budgetMap.get(item.accountId) ?? 0;
        budgetMap.set(item.accountId, cur + Number(item.amount || 0));
      }

      for (const account of accounts) {
        const amount = budgetMap.get(account.id) ?? 0;
        if (account.type === 'INCOME') {
          if (account.status === 'ACTIVE' || Math.abs(amount) >= 0.0001) {
            income.push({ accountId: account.id, name: account.name, amount });
          }
        } else if (account.type === 'EXPENSE') {
          if (account.status === 'ACTIVE' || Math.abs(amount) >= 0.0001) {
            expenses.push({ accountId: account.id, name: account.name, amount });
          }
        }
      }
    } else {
      // 3. Fetch period balances
      const balances = await this.reportsQuery.findAccountPeriodBalances(period.id);

      const balanceMap = new Map<string, { totalDebits: number; totalCredits: number }>();
      for (const bal of balances) {
        balanceMap.set(bal.accountId, {
          totalDebits: Number(bal.totalDebits),
          totalCredits: Number(bal.totalCredits),
        });
      }

      // 4. Map accounts to their category lists and compute amounts
      for (const account of accounts) {
        const bal = balanceMap.get(account.id) ?? { totalDebits: 0, totalCredits: 0 };
        let amount = 0;

        if (account.type === 'INCOME') {
          amount = bal.totalCredits - bal.totalDebits;
          if (account.status === 'ACTIVE' || Math.abs(amount) >= 0.0001) {
            income.push({
              accountId: account.id,
              name: account.name,
              amount,
            });
          }
        } else if (account.type === 'EXPENSE') {
          amount = bal.totalDebits - bal.totalCredits;
          if (account.status === 'ACTIVE' || Math.abs(amount) >= 0.0001) {
            expenses.push({
              accountId: account.id,
              name: account.name,
              amount,
            });
          }
        }
      }
    }

    // Sort by name
    income.sort((a, b) => a.name.localeCompare(b.name));
    expenses.sort((a, b) => a.name.localeCompare(b.name));

    // 5. Calculate totals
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
}
