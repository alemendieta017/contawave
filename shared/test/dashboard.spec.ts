import {
  DashboardBaseCurrencySchema,
  DashboardBudgetControlSummarySchema,
  DashboardBudgetItemSchema,
  DashboardBudgetItemStatusSchema,
  DashboardCashAccountItemSchema,
  DashboardCashFlowPointSchema,
  DashboardCategorySliceSchema,
  DashboardKpisSchema,
  DashboardObligationDirectionSchema,
  DashboardObligationSourceSchema,
  DashboardObligationStatusSchema,
  DashboardRecentTransactionKindSchema,
  DashboardRecentTransactionSchema,
  DashboardSummaryResponseSchema,
  DashboardUpcomingObligationSchema,
  NetWorthEvolutionPointSchema,
  NetWorthEvolutionResponseSchema,
} from '@sistema-contable/shared';

describe('Dashboard Shared Schemas', () => {
  it('validates enum schemas and rejects unknown values', () => {
    expect(DashboardObligationSourceSchema.safeParse('CREDIT_CARD').success).toBe(true);
    expect(DashboardObligationSourceSchema.safeParse('OTHER').success).toBe(false);
    expect(DashboardObligationDirectionSchema.safeParse('PAYABLE').success).toBe(true);
    expect(DashboardObligationDirectionSchema.safeParse('BOTH').success).toBe(false);
    expect(DashboardObligationStatusSchema.safeParse('OVERDUE').success).toBe(true);
    expect(DashboardObligationStatusSchema.safeParse('PAID').success).toBe(false);
    expect(DashboardBudgetItemStatusSchema.safeParse('EXCEEDED').success).toBe(true);
    expect(DashboardBudgetItemStatusSchema.safeParse('UNKNOWN').success).toBe(false);
    expect(DashboardRecentTransactionKindSchema.safeParse('TRANSFER').success).toBe(true);
    expect(DashboardRecentTransactionKindSchema.safeParse('LOAN').success).toBe(false);
  });

  it('validates a full DashboardSummaryResponse payload and rejects invalid nested ints', () => {
    const netWorthPoint = {
      period: '2026-12',
      date: '2026-12-31',
      assets: 1000000,
      liabilities: 200000,
      netWorth: 800000,
    };
    const netWorth = {
      history: [netWorthPoint],
      latest: { assets: 1000000, liabilities: 200000, netWorth: 800000 },
      change12Months: 150000,
      changePercentage: 23.08,
    };
    const cashAccount = { id: 'acc-1', name: 'Banco', balance: 500000 };
    const kpis = {
      netWorth: 800000,
      totalAssets: 1000000,
      totalLiabilities: 200000,
      netWorthChange12Months: 150000,
      netWorthChangePercentage: 23.08,
      availableCashTotal: 500000,
      availableCashAccounts: [cashAccount],
      monthlyIncome: 300000,
      monthlyExpense: 120000,
      monthlyNetResult: 180000,
      profitMarginPercentage: 60,
    };
    const cashFlowPoint = {
      period: '2026-12',
      label: 'Dic',
      isActual: true,
      isCurrent: true,
      initialCash: 320000,
      inflows: 300000,
      outflows: 120000,
      netFlow: 180000,
      finalCash: 500000,
    };
    const slice = { accountId: 'cat-1', accountName: 'Comida', amount: 120000, percentage: 100 };
    const budgetItem = {
      accountId: 'cat-1',
      accountName: 'Comida',
      planned: 100000,
      actual: 120000,
      executionPercentage: 120,
      status: 'EXCEEDED' as const,
    };
    const budgetControl = {
      hasBudget: true,
      periodId: 'p-1',
      totalPlanned: 100000,
      totalActual: 120000,
      executionPercentage: 120,
      exceededCount: 1,
      warningCount: 0,
      items: [budgetItem],
    };
    const obligation = {
      id: 'ob-1',
      source: 'LOAN' as const,
      title: 'Préstamo Auto',
      subtitle: 'Cuota #2',
      dueDate: '2027-01-05',
      daysUntilDue: 7,
      status: 'UPCOMING' as const,
      direction: 'PAYABLE' as const,
      amount: 200000,
      href: '/loans/1',
    };
    const recentTx = {
      id: 'tx-1',
      accountingDate: '2026-12-20',
      description: 'Compra',
      primaryAccountName: 'Banco',
      counterpartyAccountName: 'Comida',
      amountBase: 120000,
      kind: 'EXPENSE' as const,
    };
    const baseCurrency = { code: 'PYG', symbol: '₲', decimalPlaces: 0 };

    expect(NetWorthEvolutionPointSchema.safeParse(netWorthPoint).success).toBe(true);
    expect(NetWorthEvolutionResponseSchema.safeParse(netWorth).success).toBe(true);
    expect(DashboardCashAccountItemSchema.safeParse(cashAccount).success).toBe(true);
    expect(DashboardKpisSchema.safeParse(kpis).success).toBe(true);
    expect(DashboardCashFlowPointSchema.safeParse(cashFlowPoint).success).toBe(true);
    expect(DashboardCategorySliceSchema.safeParse(slice).success).toBe(true);
    expect(DashboardBudgetItemSchema.safeParse(budgetItem).success).toBe(true);
    expect(DashboardBudgetControlSummarySchema.safeParse(budgetControl).success).toBe(true);
    expect(DashboardUpcomingObligationSchema.safeParse(obligation).success).toBe(true);
    expect(DashboardRecentTransactionSchema.safeParse(recentTx).success).toBe(true);
    expect(DashboardBaseCurrencySchema.safeParse(baseCurrency).success).toBe(true);

    const parsed = DashboardSummaryResponseSchema.safeParse({
      period: '2026-12',
      baseCurrency,
      kpis,
      cashFlowForecast: [cashFlowPoint],
      netWorthEvolution: netWorth,
      categoryDistribution: { expenses: [slice], income: [] },
      budgetControl,
      upcomingObligations: [obligation],
      recentTransactions: [recentTx],
    });
    expect(parsed.success).toBe(true);

    expect(
      DashboardBudgetControlSummarySchema.safeParse({ ...budgetControl, exceededCount: 1.5 })
        .success,
    ).toBe(false);
    expect(
      DashboardUpcomingObligationSchema.safeParse({ ...obligation, daysUntilDue: 2.5 }).success,
    ).toBe(false);
  });
});
