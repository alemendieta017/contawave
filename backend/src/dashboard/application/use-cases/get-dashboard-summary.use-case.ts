import { Injectable } from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  BudgetControlItem,
  BudgetControlResponse,
  BudgetGaugeStatus,
  BudgetMatrixSectionKey,
  DashboardBudgetControlSummary,
  DashboardBudgetItem,
  DashboardBudgetItemStatus,
  DashboardCashFlowPoint,
  DashboardRecentTransaction,
  DashboardRecentTransactionKind,
  DashboardSummaryResponse,
  DashboardUpcomingObligation,
  resolveCreditCardNextPaymentDue,
} from '@sistema-contable/shared';
import { GetAccountsSummaryUseCase } from '../../../accounts/application/use-cases/get-accounts-summary.use-case';
import { GetBudgetControlUseCase } from '../../../budgets/application/use-cases/get-budget-control.use-case';
import { GetCommitmentsUseCase } from '../../../commitments/application/use-cases/get-commitments.use-case';
import { GetCreditCardsUseCase } from '../../../credit-cards/application/use-cases/get-credit-cards.use-case';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { GetLoansUseCase } from '../../../loans/application/use-cases/get-loans.use-case';
import { CashFlowStatementForecastUseCase } from '../../../reports/application/use-cases/cash-flow-statement.use-case';
import { GetCategoryStatisticsUseCase } from '../../../reports/application/use-cases/get-category-statistics.use-case';
import { NetWorthEvolutionUseCase } from '../../../reports/application/use-cases/net-worth-evolution.use-case';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import {
  DashboardPeriodRecord,
  DashboardQueryPort,
  DashboardTransactionRecord,
} from '../ports/dashboard-query.port';

const PERIOD_REGEX = /^\d{4}-(0[1-9]|1[0-2])$/;

const SHORT_SPANISH_MONTHS = [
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
] as const;

const BUDGET_STATUS_PRIORITY: Record<DashboardBudgetItemStatus, number> = {
  EXCEEDED: 0,
  WARNING: 1,
  ON_TRACK: 2,
};

function getTodayIsoDate(timezoneOffset = 0): string {
  const safeOffset = Number.isFinite(timezoneOffset) ? timezoneOffset : 0;
  const shiftedMs = Date.now() - safeOffset * 60 * 1000;
  return new Date(shiftedMs).toISOString().slice(0, 10);
}

function diffDaysIso(targetIso: string, baseIso: string): number {
  const [ty, tm, td] = targetIso.slice(0, 10).split('-').map(Number);
  const [by, bm, bd] = baseIso.slice(0, 10).split('-').map(Number);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  const baseUtc = Date.UTC(by, bm - 1, bd);
  return Math.round((targetUtc - baseUtc) / (24 * 60 * 60 * 1000));
}

function formatPeriodShortLabel(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period);
  if (!match) return period;
  const monthIdx = Number(match[2]) - 1;
  const shortYear = match[1].slice(2);
  return `${SHORT_SPANISH_MONTHS[monthIdx] ?? match[2]} ${shortYear}`;
}

function mapBudgetGaugeStatus(status: BudgetGaugeStatus): DashboardBudgetItemStatus {
  if (status === BudgetGaugeStatus.OVERBUDGET) return 'EXCEEDED';
  if (status === BudgetGaugeStatus.WARNING) return 'WARNING';
  return 'ON_TRACK';
}

function extractExpenseBudgetItems(control: BudgetControlResponse): BudgetControlItem[] {
  if (Array.isArray(control.sections) && control.sections.length > 0) {
    return control.sections
      .filter((section) => section.sectionKey !== BudgetMatrixSectionKey.INGRESOS)
      .flatMap((section) => section.items);
  }
  if (Array.isArray(control.categories) && control.categories.length > 0) {
    return control.categories
      .filter((cat) => cat.accountType !== AccountType.INCOME)
      .flatMap((cat) => cat.items);
  }
  return [];
}

function toUpcomingObligationStatus(daysUntilDue: number): 'OVERDUE' | 'DUE_TODAY' | 'UPCOMING' {
  if (daysUntilDue < 0) return 'OVERDUE';
  if (daysUntilDue === 0) return 'DUE_TODAY';
  return 'UPCOMING';
}

function roundMoney(value: number): number {
  return Number(Number(value || 0).toFixed(4));
}

@Injectable()
export class GetDashboardSummaryUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly dashboardQuery: DashboardQueryPort,
    private readonly getAccountsSummaryUseCase: GetAccountsSummaryUseCase,
    private readonly netWorthEvolutionUseCase: NetWorthEvolutionUseCase,
    private readonly cashFlowStatementForecastUseCase: CashFlowStatementForecastUseCase,
    private readonly getCategoryStatisticsUseCase: GetCategoryStatisticsUseCase,
    private readonly getBudgetControlUseCase: GetBudgetControlUseCase,
    private readonly getCreditCardsUseCase: GetCreditCardsUseCase,
    private readonly getLoansUseCase: GetLoansUseCase,
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    period?: string,
    timezoneOffset = 0,
  ): Promise<DashboardSummaryResponse> {
    const safeOffset = Number.isFinite(timezoneOffset) ? timezoneOffset : 0;
    const todayIso = getTodayIsoDate(safeOffset);
    const activePeriod = period ?? todayIso.slice(0, 7);

    if (!PERIOD_REGEX.test(activePeriod)) {
      throw new DomainValidationException('El período debe tener formato YYYY-MM.');
    }

    return this.txManager.runInTransaction(
      async () => {
        const [
          baseCurrencyEntity,
          accountsSummary,
          netWorthRaw,
          cashFlowRaw,
          expenseCategories,
          incomeCategories,
          periodRecord,
          creditCardsList,
          loansList,
          commitmentsList,
          recentTransactionsRaw,
        ] = await Promise.all([
          this.userCurrencyService.getUserBaseCurrency(userId),
          this.getAccountsSummaryUseCase.execute(userId),
          this.netWorthEvolutionUseCase.execute(userId),
          this.cashFlowStatementForecastUseCase.execute(userId, activePeriod, true, undefined, 6),
          this.getCategoryStatisticsUseCase.execute(userId, activePeriod, 'EXPENSE', safeOffset),
          this.getCategoryStatisticsUseCase.execute(userId, activePeriod, 'INCOME', safeOffset),
          this.dashboardQuery.findPeriodByUserAndName(userId, activePeriod),
          this.getCreditCardsUseCase.list(userId, safeOffset),
          this.getLoansUseCase.list(userId, safeOffset),
          this.getCommitmentsUseCase.list(userId, safeOffset),
          this.dashboardQuery.findRecentTransactions(userId, 5),
        ]);

        // 1. Available cash accounts (active ASSET accounts marked as cash/bank, non-control)
        const availableCashAccounts = (accountsSummary.accounts ?? [])
          .filter(
            (acc) =>
              acc.type === AccountType.ASSET &&
              acc.status === AccountStatus.ACTIVE &&
              Boolean(acc.isCashOrBank) &&
              !acc.isControlAccount,
          )
          .map((acc) => ({
            id: acc.id,
            name: acc.name,
            balance: roundMoney(acc.balance),
          }))
          .sort((a, b) => b.balance - a.balance);

        const availableCashTotal = roundMoney(
          availableCashAccounts.reduce((sum, acc) => sum + acc.balance, 0),
        );

        // 2. Net worth evolution trimmed to last 12 periods
        const trimmedHistory = (netWorthRaw.history ?? []).slice(-12);
        const netWorthEvolution = {
          ...netWorthRaw,
          history: trimmedHistory,
        };

        // 3. Monthly income, expense, net result and profit margin
        const monthlyIncome = roundMoney(
          incomeCategories.reduce((sum, item) => sum + item.amount, 0),
        );
        const monthlyExpense = roundMoney(
          expenseCategories.reduce((sum, item) => sum + item.amount, 0),
        );
        const monthlyNetResult = roundMoney(monthlyIncome - monthlyExpense);
        const profitMarginPercentage =
          monthlyIncome > 0 ? Number(((monthlyNetResult / monthlyIncome) * 100).toFixed(1)) : null;

        // 4. Cash flow forecast (6 rolling months)
        const cashFlowForecast: DashboardCashFlowPoint[] = (cashFlowRaw.months ?? []).map((m) => ({
          period: m.periodName,
          label: formatPeriodShortLabel(m.periodName),
          isActual: Boolean(m.isReal),
          isCurrent: Boolean(m.isCurrent),
          initialCash: roundMoney(m.initialCash),
          inflows: roundMoney(m.totalEntradas),
          outflows: roundMoney(m.totalSalidas),
          netFlow: roundMoney(m.netFlow),
          finalCash: roundMoney(m.finalCash),
        }));

        // 5. Budget control summary
        const budgetControl = await this.buildBudgetControlSummary(userId, periodRecord);

        // 6. Unified upcoming obligations across credit cards, loans and commitments
        const upcomingObligations = this.buildUpcomingObligations(
          todayIso,
          creditCardsList.cards ?? [],
          loansList.loans ?? [],
          commitmentsList.commitments ?? [],
        );

        // 7. Recent transactions (last 5)
        const recentTransactions = this.mapRecentTransactions(recentTransactionsRaw ?? []);

        return {
          period: activePeriod,
          baseCurrency: {
            code: baseCurrencyEntity.code,
            symbol: baseCurrencyEntity.symbol,
            decimalPlaces: baseCurrencyEntity.decimalPlaces,
          },
          kpis: {
            netWorth: roundMoney(accountsSummary.netWorth),
            totalAssets: roundMoney(accountsSummary.totalAssets),
            totalLiabilities: roundMoney(accountsSummary.totalLiabilities),
            netWorthChange12Months: roundMoney(netWorthRaw.change12Months),
            netWorthChangePercentage: Number(netWorthRaw.changePercentage || 0),
            availableCashTotal,
            availableCashAccounts,
            monthlyIncome,
            monthlyExpense,
            monthlyNetResult,
            profitMarginPercentage,
          },
          cashFlowForecast,
          netWorthEvolution,
          categoryDistribution: {
            expenses: expenseCategories,
            income: incomeCategories,
          },
          budgetControl,
          upcomingObligations,
          recentTransactions,
        };
      },
      { isolation: 'READ COMMITTED' },
    );
  }

  private async buildBudgetControlSummary(
    userId: string,
    periodRecord: DashboardPeriodRecord | null,
  ): Promise<DashboardBudgetControlSummary> {
    if (!periodRecord) {
      return {
        hasBudget: false,
        periodId: null,
        totalPlanned: 0,
        totalActual: 0,
        executionPercentage: 0,
        exceededCount: 0,
        warningCount: 0,
        items: [],
      };
    }

    const control = await this.getBudgetControlUseCase.execute(userId, periodRecord.id);
    const expenseItems = extractExpenseBudgetItems(control).filter((item) => item.budgeted > 0);
    const totalPlanned = roundMoney(control.summary?.totalBudgeted ?? 0);

    if (totalPlanned <= 0 && expenseItems.length === 0) {
      return {
        hasBudget: false,
        periodId: periodRecord.id,
        totalPlanned: 0,
        totalActual: 0,
        executionPercentage: 0,
        exceededCount: 0,
        warningCount: 0,
        items: [],
      };
    }

    const mappedItems: DashboardBudgetItem[] = expenseItems.map((item) => ({
      accountId: item.accountId,
      accountName: item.subRowLabel
        ? `${item.accountName} · ${item.subRowLabel}`
        : item.accountName,
      planned: roundMoney(item.budgeted),
      actual: roundMoney(item.executed),
      executionPercentage: Number((item.consumptionPercentage || 0).toFixed(1)),
      status: mapBudgetGaugeStatus(item.gaugeStatus),
    }));

    const exceededCount = mappedItems.filter((item) => item.status === 'EXCEEDED').length;
    const warningCount = mappedItems.filter((item) => item.status === 'WARNING').length;

    const sortedItems = mappedItems
      .sort((a, b) => {
        const prioDiff = BUDGET_STATUS_PRIORITY[a.status] - BUDGET_STATUS_PRIORITY[b.status];
        if (prioDiff !== 0) return prioDiff;
        return b.executionPercentage - a.executionPercentage;
      })
      .slice(0, 5);

    return {
      hasBudget: true,
      periodId: periodRecord.id,
      totalPlanned,
      totalActual: roundMoney(control.summary?.totalExecuted ?? 0),
      executionPercentage: Number((control.summary?.overallConsumptionPercentage ?? 0).toFixed(1)),
      exceededCount,
      warningCount,
      items: sortedItems,
    };
  }

  private buildUpcomingObligations(
    todayIso: string,
    cards: Awaited<ReturnType<GetCreditCardsUseCase['list']>>['cards'],
    loans: Awaited<ReturnType<GetLoansUseCase['list']>>['loans'],
    commitments: Awaited<ReturnType<GetCommitmentsUseCase['list']>>['commitments'],
  ): DashboardUpcomingObligation[] {
    const items: DashboardUpcomingObligation[] = [
      ...this.mapCreditCardObligations(todayIso, cards),
      ...this.mapLoanObligations(todayIso, loans),
      ...this.mapCommitmentObligations(todayIso, commitments),
    ];

    return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).slice(0, 8);
  }

  private mapCreditCardObligations(
    todayIso: string,
    cards: Awaited<ReturnType<GetCreditCardsUseCase['list']>>['cards'],
  ): DashboardUpcomingObligation[] {
    const items: DashboardUpcomingObligation[] = [];
    for (const card of cards) {
      if (card.status !== 'ACTIVE') continue;

      const due = resolveCreditCardNextPaymentDue(card, todayIso, {
        fallbackToTotalDebt: true,
      });
      if (!due?.dueDate || due.amount <= 0) continue;

      const daysUntilDue = diffDaysIso(due.dueDate, todayIso);
      if (daysUntilDue > 30) continue;

      const rate = Number(card.rateToBase || 1);
      items.push({
        id: `cc-${card.id}-${due.period}`,
        source: 'CREDIT_CARD',
        title: card.name,
        subtitle: due.label || due.period,
        dueDate: due.dueDate.slice(0, 10),
        daysUntilDue,
        status: toUpcomingObligationStatus(daysUntilDue),
        direction: 'PAYABLE',
        amount: roundMoney(due.amount * rate),
        href: `/credit-cards/${card.id}`,
      });
    }
    return items;
  }

  private mapLoanObligations(
    todayIso: string,
    loans: Awaited<ReturnType<GetLoansUseCase['list']>>['loans'],
  ): DashboardUpcomingObligation[] {
    const items: DashboardUpcomingObligation[] = [];
    for (const loan of loans) {
      if (loan.status !== 'ACTIVE') continue;
      const rate = Number(loan.rateToBase || 1);
      for (const inst of loan.installments ?? []) {
        if (inst.status === 'PAID' || inst.pendingTotal <= 0 || !inst.dueDate) continue;
        const daysUntilDue = diffDaysIso(inst.dueDate, todayIso);
        if (daysUntilDue > 30) continue;

        items.push({
          id: `loan-${inst.id}`,
          source: 'LOAN',
          title: loan.name,
          subtitle: `Cuota ${inst.installmentNumber}/${loan.totalInstallmentsCount}`,
          dueDate: inst.dueDate.slice(0, 10),
          daysUntilDue,
          status: toUpcomingObligationStatus(daysUntilDue),
          direction: 'PAYABLE',
          amount: roundMoney(inst.pendingTotal * rate),
          href: `/loans/${loan.id}`,
        });
      }
    }
    return items;
  }

  private mapCommitmentObligations(
    todayIso: string,
    commitments: Awaited<ReturnType<GetCommitmentsUseCase['list']>>['commitments'],
  ): DashboardUpcomingObligation[] {
    const items: DashboardUpcomingObligation[] = [];
    for (const commitment of commitments) {
      if (commitment.status === 'PAID') continue;
      for (const inst of commitment.installments ?? []) {
        if (inst.status === 'PAID' || inst.pendingAmount <= 0 || !inst.dueDate) continue;
        const daysUntilDue = diffDaysIso(inst.dueDate, todayIso);
        if (daysUntilDue > 30) continue;

        items.push({
          id: `commitment-${inst.id}`,
          source: 'COMMITMENT',
          title: commitment.description,
          subtitle: commitment.contactName || null,
          dueDate: inst.dueDate.slice(0, 10),
          daysUntilDue,
          status: toUpcomingObligationStatus(daysUntilDue),
          direction: commitment.direction === 'INFLOW' ? 'RECEIVABLE' : 'PAYABLE',
          amount: roundMoney(inst.pendingAmount),
          href: `/commitments/${commitment.id}`,
        });
      }
    }
    return items;
  }

  private mapRecentTransactions(
    transactions: DashboardTransactionRecord[],
  ): DashboardRecentTransaction[] {
    return transactions.map((tx) => {
      const entries = tx.entries ?? [];
      const expenseEntry = entries.find((e) => e.account?.type === AccountType.EXPENSE);
      const incomeEntry = entries.find((e) => e.account?.type === AccountType.INCOME);

      let kind: DashboardRecentTransactionKind = 'TRANSFER';
      let primaryAccountName = entries[0]?.account?.name ?? 'Movimiento';
      let counterpartyAccountName: string | null;
      let amountBase: number;

      if (expenseEntry) {
        kind = 'EXPENSE';
        primaryAccountName = expenseEntry.account?.name ?? primaryAccountName;
        const other = entries.find((e) => e.id !== expenseEntry.id);
        counterpartyAccountName = other?.account?.name ?? null;
        amountBase = entries
          .filter((e) => e.account?.type === AccountType.EXPENSE && e.entryType === 'DEBIT')
          .reduce((sum, e) => sum + Number(e.amountBase || 0), 0);
        if (amountBase === 0) {
          amountBase = Number(expenseEntry.amountBase || 0);
        }
      } else if (incomeEntry) {
        kind = 'INCOME';
        primaryAccountName = incomeEntry.account?.name ?? primaryAccountName;
        const other = entries.find((e) => e.id !== incomeEntry.id);
        counterpartyAccountName = other?.account?.name ?? null;
        amountBase = entries
          .filter((e) => e.account?.type === AccountType.INCOME && e.entryType === 'CREDIT')
          .reduce((sum, e) => sum + Number(e.amountBase || 0), 0);
        if (amountBase === 0) {
          amountBase = Number(incomeEntry.amountBase || 0);
        }
      } else {
        const debitEntry = entries.find((e) => e.entryType === 'DEBIT');
        const creditEntry = entries.find((e) => e.entryType === 'CREDIT');
        primaryAccountName = debitEntry?.account?.name ?? primaryAccountName;
        counterpartyAccountName = creditEntry?.account?.name ?? null;
        amountBase = entries
          .filter((e) => e.entryType === 'DEBIT')
          .reduce((sum, e) => sum + Number(e.amountBase || 0), 0);
      }

      return {
        id: tx.id,
        accountingDate: String(tx.accountingDate).slice(0, 10),
        description: tx.description,
        primaryAccountName,
        counterpartyAccountName,
        amountBase: roundMoney(amountBase),
        kind,
      };
    });
  }
}
