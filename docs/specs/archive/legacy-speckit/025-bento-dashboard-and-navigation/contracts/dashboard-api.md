# API & Shared Contract: Dashboard Summary

**Endpoint**: `GET /api/dashboard/summary`  
**Auth**: `JwtAuthGuard` (Bearer token)  
**Shared Module**: `shared/src/dashboard.ts` (re-exportado en `shared/src/index.ts`)

---

## Query Parameters

| Parámetro        | Tipo     | Requerido | Default                | Reglas                                                                                   |
| :--------------- | :------- | :-------: | :--------------------- | :--------------------------------------------------------------------------------------- |
| `period`         | `string` |    No     | Mes actual (`YYYY-MM`) | Regex `/^\d{4}-(0[1-9]\|1[0-2])$/`. Si es inválido responde `400 Bad Request`.           |
| `timezoneOffset` | `number` |    No     | `0`                    | Minutos de desfase respecto a UTC (misma convención que `GetCategoryStatisticsUseCase`). |

---

## Response Schema (`DashboardSummaryResponse`)

```ts
import { z } from 'zod';
import { NetWorthEvolutionResponseSchema } from './index'; // o tipo equivalente existente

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
  period: z.string(), // YYYY-MM
  label: z.string(), // ej. "Dic 26"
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

export const DashboardBudgetItemSchema = z.object({
  accountId: z.string(),
  accountName: z.string(),
  planned: z.number(),
  actual: z.number(),
  executionPercentage: z.number(),
  status: z.enum(['ON_TRACK', 'WARNING', 'EXCEEDED']),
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
  dueDate: z.string(), // YYYY-MM-DD
  daysUntilDue: z.number().int(),
  status: DashboardObligationStatusSchema,
  direction: DashboardObligationDirectionSchema,
  amount: z.number(),
  href: z.string(), // /credit-cards/:id | /loans/:id | /commitments/:id
});
export type DashboardUpcomingObligation = z.infer<typeof DashboardUpcomingObligationSchema>;

export const DashboardRecentTransactionSchema = z.object({
  id: z.string(),
  accountingDate: z.string(), // YYYY-MM-DD
  description: z.string(),
  primaryAccountName: z.string(),
  counterpartyAccountName: z.string().nullable(),
  amountBase: z.number(),
  kind: z.enum(['INCOME', 'EXPENSE', 'TRANSFER']),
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
```

---

## Reglas de Negocio Clave del Contrato

1. **`availableCashAccounts`:** incluye todas las cuentas activas `ASSET` con `isCashOrBank === true` (excluyendo cuentas de control del sistema), ordenadas de mayor a menor saldo. La UI decide mostrar todas si `length <= 3`, o las primeras 2 + fila agrupada `Otras N cuentas` con `sum(slice(2))` si `length >= 4`.
2. **`profitMarginPercentage`:** `monthlyIncome > 0 ? Number(((monthlyNetResult / monthlyIncome) * 100).toFixed(1)) : null`. Si `monthlyIncome === 0`, devuelve `null` (nunca `NaN` ni `Infinity`).
3. **`upcomingObligations`:** consolida vencidos impagos (`daysUntilDue < 0`, `status: 'OVERDUE'`), vencimientos del día (`daysUntilDue === 0`, `status: 'DUE_TODAY'`) y próximos 30 días (`1..30`, `status: 'UPCOMING'`) de Tarjetas, Préstamos y Pagos y Cobros, ordenados por `dueDate ASC` (máximo 8 elementos).
4. **Endpoint eliminado:** `GET /api/reports/statistics` se elimina por completo de `ReportsController` (devuelve `404`).
