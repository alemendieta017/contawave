import { Injectable, Optional } from '@nestjs/common';
import {
  BudgetControlCategory,
  BudgetControlItem,
  BudgetControlResponse,
  BudgetControlSection,
  BudgetControlSummary,
  BudgetGaugeStatus,
  BudgetMatrixSectionKey,
  CashFlowDirection,
} from '@sistema-contable/shared';
import { CommitmentCashFlowAdapter } from '../../commitments/application/commitment-cash-flow.adapter';
import { LoanCashFlowAdapter } from '../../loans/application/loan-cash-flow.adapter';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { getFriendlyPeriodName } from '../../shared/domain/date.utils';
import { EntityNotFoundException } from '../../shared/domain/exceptions/domain.exception';
import { BudgetRepository } from '../domain/repositories/budget.repository';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
} from './ports/budget-analytics-query.port';

@Injectable()
export class GetBudgetControlUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
    @Optional()
    private readonly commitmentCashFlowAdapter?: CommitmentCashFlowAdapter,
    @Optional()
    private readonly loanCashFlowAdapter?: LoanCashFlowAdapter,
  ) {}

  async execute(userId: string, periodId: string): Promise<BudgetControlResponse> {
    return this.transactionManager.runInTransaction(async () => {
      const period = await this.analyticsQuery.findPeriodByIdAndUser(periodId, userId);

      if (!period) {
        throw new EntityNotFoundException(`Period with ID '${periodId}' not found.`);
      }

      const commitmentItems = this.commitmentCashFlowAdapter
        ? (await this.commitmentCashFlowAdapter.getScheduledCashFlowItems(
            userId,
            String(period.startDate),
            String(period.endDate),
          )) || []
        : [];
      const loanItems = this.loanCashFlowAdapter
        ? (await this.loanCashFlowAdapter.getScheduledCashFlowItems(
            userId,
            String(period.startDate),
            String(period.endDate),
          )) || []
        : [];
      const scheduledItems = [...commitmentItems, ...loanItems];

      const committedByAccountDir = new Map<string, number>();
      for (const item of scheduledItems) {
        const dir =
          item.direction === 'INFLOW'
            ? CashFlowDirection.INGRESO_EFECTIVO
            : CashFlowDirection.EGRESO_EFECTIVO;
        const key = `${item.categoryAccountId}_${dir}`;
        committedByAccountDir.set(key, (committedByAccountDir.get(key) || 0) + item.amount);
      }
      const consumedCommittedKeys = new Set<string>();
      const consumeCommitted = (accountId: string, dir: CashFlowDirection): number => {
        const key = `${accountId}_${dir}`;
        if (consumedCommittedKeys.has(key)) return 0;
        consumedCommittedKeys.add(key);
        return committedByAccountDir.get(key) || 0;
      };

      // Fetch all active accounts of user (excluding cash/bank, control, equity, and capital system accounts)
      const rawAccounts = await this.analyticsQuery.findActiveMatrixAccounts(userId);

      const accounts = rawAccounts.filter(
        (acc) => acc.type !== 'EQUITY' && !acc.isControlAccount && acc.systemRole !== 'CAPITAL',
      );

      const accountMap = new Map<string, BudgetAccountSummary>();
      for (const acc of accounts) {
        accountMap.set(acc.id, acc);
      }

      // Fetch budget header and items for this period
      const budget = await this.budgetRepository.findByUserAndPeriodId(userId, periodId, {
        includeItems: true,
      });

      const budgetItems = budget?.items || [];

      // Query posted journal entries for this period date range
      const entrySums = await this.analyticsQuery.getJournalEntrySumsByDateRange(
        userId,
        period.startDate,
        period.endDate,
        false,
      );

      // Helper to compute gauge status from consumption percentage & section
      const evaluateGaugeStatus = (
        consumption: number,
        isIncome: boolean = false,
      ): BudgetGaugeStatus => {
        if (isIncome) {
          return consumption >= 75 ? BudgetGaugeStatus.NORMAL : BudgetGaugeStatus.WARNING;
        }
        if (consumption >= 100) {
          return BudgetGaugeStatus.OVERBUDGET;
        }
        if (consumption >= 75) {
          return BudgetGaugeStatus.WARNING;
        }
        return BudgetGaugeStatus.NORMAL;
      };

      // Helper to build a BudgetControlItem
      const createControlItem = (
        accountId: string,
        accountName: string,
        accountCode: string | undefined,
        subRowId: string | null,
        subRowLabel: string | null,
        cashFlowDirection: CashFlowDirection,
        budgeted: number,
        executed: number,
        committed: number = 0,
        isIncome: boolean = false,
      ): BudgetControlItem => {
        const available = budgeted - executed - committed;
        const consumptionPercentage =
          budgeted > 0 ? Number(((executed / budgeted) * 100).toFixed(1)) : executed > 0 ? 100 : 0;

        const gaugeStatus = evaluateGaugeStatus(consumptionPercentage, isIncome);

        return {
          accountId,
          accountName: subRowLabel ? `${accountName} - ${subRowLabel}` : accountName,
          accountCode,
          subRowId: subRowId || null,
          subRowLabel: subRowLabel || null,
          cashFlowDirection,
          budgeted,
          executed,
          committed,
          available,
          consumptionPercentage,
          gaugeStatus,
        };
      };

      // 1. INGRESOS (P&L Income accounts auto-loaded + on-demand balance inflow items)
      const incomeItems: BudgetControlItem[] = [];
      const incomeAccounts = accounts.filter((a) => a.type === 'INCOME');

      for (const acc of incomeAccounts) {
        const matchingBudgetItem = budgetItems.find((b) => b.accountId === acc.id && !b.subRowId);
        const budgeted = matchingBudgetItem ? Number(matchingBudgetItem.amount) : 0;
        const sums = entrySums[acc.id] || { DEBIT: 0, CREDIT: 0 };
        // P&L Income executed = Credits - Debits
        const executed = Math.max(0, sums.CREDIT - sums.DEBIT);

        incomeItems.push(
          createControlItem(
            acc.id,
            acc.name,
            acc.name.substring(0, 10),
            null,
            null,
            CashFlowDirection.INGRESO_EFECTIVO,
            budgeted,
            executed,
            consumeCommitted(acc.id, CashFlowDirection.INGRESO_EFECTIVO),
            true,
          ),
        );
      }

      // 2. GASTOS_VIDA (P&L Expense accounts auto-loaded)
      const expenseItems: BudgetControlItem[] = [];
      const expenseAccounts = accounts.filter((a) => a.type === 'EXPENSE');

      for (const acc of expenseAccounts) {
        const matchingBudgetItem = budgetItems.find((b) => b.accountId === acc.id && !b.subRowId);
        const budgeted = matchingBudgetItem ? Number(matchingBudgetItem.amount) : 0;
        const sums = entrySums[acc.id] || { DEBIT: 0, CREDIT: 0 };
        // P&L Expense executed = Debits - Credits
        const executed = Math.max(0, sums.DEBIT - sums.CREDIT);

        expenseItems.push(
          createControlItem(
            acc.id,
            acc.name,
            acc.name.substring(0, 10),
            null,
            null,
            CashFlowDirection.EGRESO_EFECTIVO,
            budgeted,
            executed,
            consumeCommitted(acc.id, CashFlowDirection.EGRESO_EFECTIVO),
            false,
          ),
        );
      }

      // 3. AHORRO_INVERSIONES (Balance Asset accounts budgeted on-demand or with ledger activity)
      const investmentItems: BudgetControlItem[] = [];
      const assetBudgets = budgetItems.filter((b) => {
        const acc = accountMap.get(b.accountId);
        return acc?.type === 'ASSET';
      });

      for (const b of assetBudgets) {
        const acc = accountMap.get(b.accountId);
        if (!acc) continue;

        const budgeted = Number(b.amount);
        const sums = entrySums[acc.id] || { DEBIT: 0, CREDIT: 0 };
        const direction =
          b.cashFlowDirection === CashFlowDirection.INGRESO_EFECTIVO
            ? CashFlowDirection.INGRESO_EFECTIVO
            : CashFlowDirection.EGRESO_EFECTIVO;

        // Inversión / Aporte (Salida): debits. Rescate / Desinversión (Entrada): credits.
        const executed =
          direction === CashFlowDirection.INGRESO_EFECTIVO
            ? Math.max(0, sums.CREDIT)
            : Math.max(0, sums.DEBIT);

        investmentItems.push(
          createControlItem(
            acc.id,
            acc.name,
            acc.name.substring(0, 10),
            b.subRowId || null,
            b.subRowLabel || null,
            direction,
            budgeted,
            executed,
            consumeCommitted(acc.id, direction),
            direction === CashFlowDirection.INGRESO_EFECTIVO,
          ),
        );
      }

      // 4. DEUDAS_FINANCIACION (Balance Liability/Equity accounts budgeted on-demand or with ledger activity)
      const debtItems: BudgetControlItem[] = [];
      const debtBudgets = budgetItems.filter((b) => {
        const acc = accountMap.get(b.accountId);
        return acc?.type === 'LIABILITY';
      });

      for (const b of debtBudgets) {
        const acc = accountMap.get(b.accountId);
        if (!acc) continue;

        const budgeted = Number(b.amount);
        const sums = entrySums[acc.id] || { DEBIT: 0, CREDIT: 0 };
        const direction =
          b.cashFlowDirection === CashFlowDirection.INGRESO_EFECTIVO
            ? CashFlowDirection.INGRESO_EFECTIVO
            : CashFlowDirection.EGRESO_EFECTIVO;

        // Pago / Amortización (Salida): debits. Préstamo / Financiación (Entrada): credits.
        const executed =
          direction === CashFlowDirection.INGRESO_EFECTIVO
            ? Math.max(0, sums.CREDIT)
            : Math.max(0, sums.DEBIT);

        debtItems.push(
          createControlItem(
            acc.id,
            acc.name,
            acc.name.substring(0, 10),
            b.subRowId || null,
            b.subRowLabel || null,
            direction,
            budgeted,
            executed,
            consumeCommitted(acc.id, direction),
            direction === CashFlowDirection.INGRESO_EFECTIVO,
          ),
        );
      }

      // Helper to build section object
      const buildSection = (
        sectionKey: BudgetMatrixSectionKey,
        sectionTitle: string,
        items: BudgetControlItem[],
        isIncome: boolean = false,
      ): BudgetControlSection => {
        const budgeted = items.reduce((sum, i) => sum + i.budgeted, 0);
        const executed = items.reduce((sum, i) => sum + i.executed, 0);
        const committed = items.reduce((sum, i) => sum + i.committed, 0);
        const available = budgeted - executed - committed;
        const consumptionPercentage =
          budgeted > 0 ? Number(((executed / budgeted) * 100).toFixed(1)) : executed > 0 ? 100 : 0;

        const gaugeStatus = evaluateGaugeStatus(consumptionPercentage, isIncome);

        return {
          sectionKey,
          sectionTitle,
          budgeted,
          executed,
          committed,
          available,
          consumptionPercentage,
          gaugeStatus,
          items,
        };
      };

      const sections: BudgetControlSection[] = [
        buildSection(BudgetMatrixSectionKey.INGRESOS, 'Ingresos', incomeItems, true),
        buildSection(BudgetMatrixSectionKey.GASTOS_VIDA, 'Egresos', expenseItems, false),
        buildSection(
          BudgetMatrixSectionKey.AHORRO_INVERSIONES,
          'Ahorro e Inversiones',
          investmentItems,
          false,
        ),
        buildSection(
          BudgetMatrixSectionKey.DEUDAS_FINANCIACION,
          'Deudas y Financiación',
          debtItems,
          false,
        ),
      ];

      // Build categories for backward compatibility
      const categories: BudgetControlCategory[] = sections.map((s) => ({
        categoryName: s.sectionTitle,
        accountType:
          s.sectionKey === BudgetMatrixSectionKey.INGRESOS
            ? 'INCOME'
            : s.sectionKey === BudgetMatrixSectionKey.GASTOS_VIDA
              ? 'EXPENSE'
              : s.sectionKey === BudgetMatrixSectionKey.AHORRO_INVERSIONES
                ? 'ASSET'
                : 'LIABILITY',
        budgeted: s.budgeted,
        executed: s.executed,
        committed: s.committed,
        available: s.available,
        consumptionPercentage: s.consumptionPercentage,
        gaugeStatus: s.gaugeStatus,
        items: s.items,
      }));

      // Calculate Grand Totals across all sections
      const totalBudgeted = sections.reduce((sum, s) => sum + s.budgeted, 0);
      const totalExecuted = sections.reduce((sum, s) => sum + s.executed, 0);
      const totalCommitted = sections.reduce((sum, s) => sum + s.committed, 0);
      const totalAvailable = totalBudgeted - totalExecuted - totalCommitted;
      const overallConsumptionPercentage =
        totalBudgeted > 0
          ? Number(((totalExecuted / totalBudgeted) * 100).toFixed(1))
          : totalExecuted > 0
            ? 100
            : 0;

      const overallGaugeStatus = evaluateGaugeStatus(overallConsumptionPercentage, false);

      const summary: BudgetControlSummary = {
        totalBudgeted,
        totalExecuted,
        totalCommitted,
        totalAvailable,
        overallConsumptionPercentage,
        overallGaugeStatus,
      };

      return {
        periodId: period.id,
        periodName: period.name,
        friendlyName: getFriendlyPeriodName(period.name),
        isLocked: period.status === 'CLOSED',
        summary,
        sections,
        categories,
      };
    });
  }
}
