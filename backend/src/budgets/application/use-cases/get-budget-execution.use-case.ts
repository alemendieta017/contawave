import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import {
  IBudgetExecutionReport,
  IExecutionItem,
  IExpenseExecutionItem,
} from '../../domain/models/budget.model';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import { BudgetAnalyticsQueryPort } from '../ports/budget-analytics-query.port';

@Injectable()
export class GetBudgetExecutionUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  async execute(userId: string, periodId: string): Promise<IBudgetExecutionReport> {
    return this.transactionManager.runInTransaction(async () => {
      // 1. Fetch period details
      const period = await this.analyticsQuery.findPeriodByIdAndUser(periodId, userId);

      if (!period) {
        throw new EntityNotFoundException(`Period with ID ${periodId} not found`);
      }

      // 2. Fetch budget metadata & items
      const budget = await this.budgetRepository.findByUserAndPeriodId(userId, periodId, {
        includeItems: true,
      });

      if (!budget) {
        throw new EntityNotFoundException(`Budget not found for period ID ${periodId}`);
      }

      // 3. Query real sums for the period
      const sumMap = await this.analyticsQuery.getJournalEntrySumsByDateRange(
        userId,
        period.startDate,
        period.endDate,
        true,
      );

      // 4. Load all user accounts
      const accounts = await this.analyticsQuery.findAllUserAccounts(userId);

      // Map budget items to Map for quick lookup
      const budgetItemMap = new Map<string, number>();
      for (const item of budget.items) {
        budgetItemMap.set(item.accountId, Number(item.amount || 0));
      }

      // Filter eligible accounts: exclude EQUITY, and cash/bank from main sections.
      // Must be ACTIVE or have budgeted amount or transaction entries in the period.
      const eligibleAccounts = accounts.filter((acc) => {
        if (acc.type === 'EQUITY') {
          return false;
        }

        if (acc.type === 'ASSET' && acc.isCashOrBank) {
          return false;
        }

        const hasBudget = budgetItemMap.has(acc.id);
        const hasReal = sumMap[acc.id] !== undefined;

        return acc.status === 'ACTIVE' || hasBudget || hasReal;
      });

      // 5. Query Saldo de Caja Inicial Real (Sum of opening balances of cash/bank accounts)
      const initialCash = await this.analyticsQuery.getInitialCashBalanceForPeriod(
        userId,
        periodId,
        false,
      );

      // Helper function to format numbers to 2 decimals
      const formatAmount = (val: number): number => {
        const rounded = parseFloat(Number(val).toFixed(2));
        return Object.is(rounded, -0) ? 0 : rounded;
      };

      const income: IExecutionItem[] = [];
      const expense: IExpenseExecutionItem[] = [];
      const savings: IExecutionItem[] = [];
      const debt: IExecutionItem[] = [];

      for (const acc of eligibleAccounts) {
        const sums = sumMap[acc.id] || { DEBIT: 0, CREDIT: 0 };
        const budgeted = budgetItemMap.get(acc.id) || 0;

        if (acc.type === 'INCOME') {
          const real = sums.CREDIT - sums.DEBIT;
          const deviation = real - budgeted;
          income.push({
            accountId: acc.id,
            accountName: acc.name,
            budgeted: formatAmount(budgeted),
            real: formatAmount(real),
            deviation: formatAmount(deviation),
            isNegativeDeviation: formatAmount(real) < formatAmount(budgeted),
          });
        } else if (acc.type === 'EXPENSE') {
          const real = sums.DEBIT - sums.CREDIT;
          const available = budgeted - real;
          expense.push({
            accountId: acc.id,
            accountName: acc.name,
            budgeted: formatAmount(budgeted),
            real: formatAmount(real),
            deviation: formatAmount(available),
            available: formatAmount(available),
            isNegativeDeviation: formatAmount(real) > formatAmount(budgeted),
          });
        } else if (acc.type === 'ASSET') {
          const real = sums.CREDIT - sums.DEBIT;
          const deviation = real - budgeted;
          savings.push({
            accountId: acc.id,
            accountName: acc.name,
            budgeted: formatAmount(budgeted),
            real: formatAmount(real),
            deviation: formatAmount(deviation),
            isNegativeDeviation: formatAmount(deviation) < 0,
          });
        } else if (acc.type === 'LIABILITY') {
          const real = sums.CREDIT - sums.DEBIT;
          const deviation = real - budgeted;
          debt.push({
            accountId: acc.id,
            accountName: acc.name,
            budgeted: formatAmount(budgeted),
            real: formatAmount(real),
            deviation: formatAmount(deviation),
            isNegativeDeviation: formatAmount(deviation) < 0,
          });
        }
      }

      // Sort alphabetically by accountName
      income.sort((a, b) => a.accountName.localeCompare(b.accountName));
      expense.sort((a, b) => a.accountName.localeCompare(b.accountName));
      savings.sort((a, b) => a.accountName.localeCompare(b.accountName));
      debt.sort((a, b) => a.accountName.localeCompare(b.accountName));

      // Calculate totals
      const totalBudgetedIncome = formatAmount(income.reduce((sum, x) => sum + x.budgeted, 0));
      const totalRealIncome = formatAmount(income.reduce((sum, x) => sum + x.real, 0));
      const totalBudgetedExpense = formatAmount(expense.reduce((sum, x) => sum + x.budgeted, 0));
      const totalRealExpense = formatAmount(expense.reduce((sum, x) => sum + x.real, 0));

      const totalBudgetedSavings = savings.reduce((sum, x) => sum + x.budgeted, 0);
      const totalRealSavings = savings.reduce((sum, x) => sum + x.real, 0);
      const totalBudgetedDebt = debt.reduce((sum, x) => sum + x.budgeted, 0);
      const totalRealDebt = debt.reduce((sum, x) => sum + x.real, 0);

      const budgetedNetFinancial = formatAmount(totalBudgetedSavings + totalBudgetedDebt);
      const realNetFinancial = formatAmount(totalRealSavings + totalRealDebt);

      const budgetedNetConsumos = formatAmount(totalBudgetedIncome - totalBudgetedExpense);
      const realNetConsumos = formatAmount(totalRealIncome - totalRealExpense);

      const budgetedNetFlow = formatAmount(budgetedNetConsumos + budgetedNetFinancial);
      const realNetFlow = formatAmount(realNetConsumos + realNetFinancial);

      const projectedFinalCash = formatAmount(initialCash + budgetedNetFlow);
      const realFinalCash = formatAmount(initialCash + realNetFlow);

      return {
        periodName: period.name,
        friendlyName: budget.name || period.name,
        startDate: period.startDate,
        endDate: period.endDate,
        consumos: {
          income,
          expense,
          totalBudgetedIncome,
          totalRealIncome,
          totalBudgetedExpense,
          totalRealExpense,
        },
        ahorrosInversiones: savings,
        deudasTarjetas: debt,
        resumenLiquidez: {
          saldoCajaInicialReal: formatAmount(initialCash),
          flujoNetoConsumos: {
            budgeted: budgetedNetConsumos,
            real: realNetConsumos,
          },
          flujoNetoFinanciero: {
            budgeted: budgetedNetFinancial,
            real: realNetFinancial,
          },
          flujoCajaNetoMes: {
            budgeted: budgetedNetFlow,
            real: realNetFlow,
          },
          saldoCajaFinal: {
            projected: projectedFinalCash,
            real: realFinalCash,
          },
        },
      };
    });
  }
}
