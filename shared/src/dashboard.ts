import { z } from 'zod';

export const NetWorthEvolutionPointSchema = z.object({
  period: z.string(),
  date: z.string(),
  assets: z.number(),
  liabilities: z.number(),
  netWorth: z.number(),
});

export const NetWorthEvolutionResponseSchema = z.object({
  history: z.array(NetWorthEvolutionPointSchema),
  latest: z.object({
    assets: z.number(),
    liabilities: z.number(),
    netWorth: z.number(),
  }),
  change12Months: z.number(),
  changePercentage: z.number(),
});

export const DashboardObligationSourceSchema = z.enum(['CREDIT_CARD', 'LOAN', 'COMMITMENT']);
export type DashboardObligationSource = z.infer<typeof DashboardObligationSourceSchema>;

export const DashboardObligationDirectionSchema = z.enum(['PAYABLE', 'RECEIVABLE']);
export type DashboardObligationDirection = z.infer<typeof DashboardObligationDirectionSchema>;

export const DashboardObligationStatusSchema = z.enum(['OVERDUE', 'DUE_TODAY', 'UPCOMING']);
export type DashboardObligationStatus = z.infer<typeof DashboardObligationStatusSchema>;

export const DashboardCashAccountItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  balance: z.number(),
});
export type DashboardCashAccountItem = z.infer<typeof DashboardCashAccountItemSchema>;

export const DashboardKpisSchema = z.object({
  netWorth: z.number(),
  totalAssets: z.number(),
  totalLiabilities: z.number(),
  netWorthChange12Months: z.number(),
  netWorthChangePercentage: z.number(),
  availableCashTotal: z.number(),
  availableCashAccounts: z.array(DashboardCashAccountItemSchema),
  monthlyIncome: z.number(),
  monthlyExpense: z.number(),
  monthlyNetResult: z.number(),
  profitMarginPercentage: z.number().nullable(),
});
export type DashboardKpis = z.infer<typeof DashboardKpisSchema>;

export const DashboardCashFlowPointSchema = z.object({
  period: z.string(),
  label: z.string(),
  isActual: z.boolean(),
  isCurrent: z.boolean(),
  initialCash: z.number(),
  inflows: z.number(),
  outflows: z.number(),
  netFlow: z.number(),
  finalCash: z.number(),
});
export type DashboardCashFlowPoint = z.infer<typeof DashboardCashFlowPointSchema>;

export const DashboardCategorySliceSchema = z.object({
  accountId: z.string(),
  accountName: z.string(),
  amount: z.number(),
  percentage: z.number(),
});
export type DashboardCategorySlice = z.infer<typeof DashboardCategorySliceSchema>;

export const DashboardBudgetItemStatusSchema = z.enum(['ON_TRACK', 'WARNING', 'EXCEEDED']);
export type DashboardBudgetItemStatus = z.infer<typeof DashboardBudgetItemStatusSchema>;

export const DashboardBudgetItemSchema = z.object({
  accountId: z.string(),
  accountName: z.string(),
  planned: z.number(),
  actual: z.number(),
  executionPercentage: z.number(),
  status: DashboardBudgetItemStatusSchema,
});
export type DashboardBudgetItem = z.infer<typeof DashboardBudgetItemSchema>;

export const DashboardBudgetControlSummarySchema = z.object({
  hasBudget: z.boolean(),
  periodId: z.string().nullable(),
  totalPlanned: z.number(),
  totalActual: z.number(),
  executionPercentage: z.number(),
  exceededCount: z.number().int(),
  warningCount: z.number().int(),
  items: z.array(DashboardBudgetItemSchema),
});
export type DashboardBudgetControlSummary = z.infer<typeof DashboardBudgetControlSummarySchema>;

export const DashboardUpcomingObligationSchema = z.object({
  id: z.string(),
  source: DashboardObligationSourceSchema,
  title: z.string(),
  subtitle: z.string().nullable(),
  dueDate: z.string(),
  daysUntilDue: z.number().int(),
  status: DashboardObligationStatusSchema,
  direction: DashboardObligationDirectionSchema,
  amount: z.number(),
  href: z.string(),
});
export type DashboardUpcomingObligation = z.infer<typeof DashboardUpcomingObligationSchema>;

export const DashboardRecentTransactionKindSchema = z.enum(['INCOME', 'EXPENSE', 'TRANSFER']);
export type DashboardRecentTransactionKind = z.infer<typeof DashboardRecentTransactionKindSchema>;

export const DashboardRecentTransactionSchema = z.object({
  id: z.string(),
  accountingDate: z.string(),
  description: z.string(),
  primaryAccountName: z.string(),
  counterpartyAccountName: z.string().nullable(),
  amountBase: z.number(),
  kind: DashboardRecentTransactionKindSchema,
});
export type DashboardRecentTransaction = z.infer<typeof DashboardRecentTransactionSchema>;

export const DashboardBaseCurrencySchema = z.object({
  code: z.string(),
  symbol: z.string(),
  decimalPlaces: z.number().int(),
});
export type DashboardBaseCurrency = z.infer<typeof DashboardBaseCurrencySchema>;

export const DashboardSummaryResponseSchema = z.object({
  period: z.string(),
  baseCurrency: DashboardBaseCurrencySchema,
  kpis: DashboardKpisSchema,
  cashFlowForecast: z.array(DashboardCashFlowPointSchema),
  netWorthEvolution: NetWorthEvolutionResponseSchema,
  categoryDistribution: z.object({
    expenses: z.array(DashboardCategorySliceSchema),
    income: z.array(DashboardCategorySliceSchema),
  }),
  budgetControl: DashboardBudgetControlSummarySchema,
  upcomingObligations: z.array(DashboardUpcomingObligationSchema),
  recentTransactions: z.array(DashboardRecentTransactionSchema),
});
export type DashboardSummaryResponse = z.infer<typeof DashboardSummaryResponseSchema>;
