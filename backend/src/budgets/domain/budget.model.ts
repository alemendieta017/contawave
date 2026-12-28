import { CashFlowDirection, FlowIntention } from '@sistema-contable/shared';

export class Budget {
  constructor(
    public readonly id: string | undefined,
    public readonly userId: string,
    public readonly accountId: string,
    public readonly limit: number,
    public readonly period: string,
  ) {}

  public isExceeded(spent: number): boolean {
    return spent > this.limit;
  }

  public getSpentPercentage(spent: number): number {
    if (this.limit <= 0) return 0;
    return Number(((spent / this.limit) * 100).toFixed(2));
  }
}

export class BudgetItem {
  constructor(
    public readonly id: string | undefined,
    public readonly budgetId: string,
    public readonly accountId: string,
    public amount: number,
    public subRowId: string | null = null,
    public subRowLabel: string | null = null,
    public cashFlowDirection: CashFlowDirection | null = null,
    public flowIntention: FlowIntention | null = null,
  ) {}
}

export class BudgetEnvelope {
  constructor(
    public readonly id: string | undefined,
    public readonly userId: string,
    public readonly periodId: string,
    public name: string,
    public items: BudgetItem[] = [],
  ) {}
}

export class BudgetReassignment {
  constructor(
    public readonly id: string | undefined,
    public readonly userId: string | null,
    public readonly periodId: string,
    public readonly sourceAccountId: string,
    public readonly targetAccountId: string,
    public readonly amount: number,
    public readonly reason: string | null = null,
    public readonly createdAt?: Date,
  ) {}
}

export interface LegacyBudgetRecord {
  id: string;
  userId: string;
  accountId: string;
  accountName: string;
  limit: number;
  period: string;
  periodId?: string;
  name?: string;
}

// --- Domain Interfaces for Budgeting ---

export interface IBudgetItem {
  accountId: string;
  accountName: string;
  accountType: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  parentId: string | null;
  isCashOrBank: boolean;
  amount: number;
}

export interface IBudgetDetail {
  id: string;
  periodId: string;
  periodName: string; // e.g. '2026-06'
  friendlyName: string; // e.g. 'Junio 2026'
  startDate: string; // e.g. '2026-06-01'
  endDate: string; // e.g. '2026-06-30'
  isLocked: boolean;
  items: IBudgetItem[];
}

export interface IBudgetUpdateItemDto {
  accountId: string;
  amount: number;
}

export interface IBudgetUpdateDto {
  items: IBudgetUpdateItemDto[];
}

export interface IBudgetUpdateResponse {
  success: boolean;
  updatedCount: number;
}

export interface IBudgetReplicateDto {
  periodId: string;
  accountId: string;
  amount: number;
}

export interface IBudgetReplicateResponse {
  success: boolean;
  replicatedPeriods: string[];
}

// --- Budget Execution Report Interfaces ---

export interface IExecutionItem {
  accountId: string;
  accountName: string;
  budgeted: number;
  real: number;
  deviation: number;
  isNegativeDeviation: boolean;
}

export interface IExpenseExecutionItem extends IExecutionItem {
  available: number;
}

interface IConsumosSummary {
  income: IExecutionItem[];
  expense: IExpenseExecutionItem[];
  totalBudgetedIncome: number;
  totalRealIncome: number;
  totalBudgetedExpense: number;
  totalRealExpense: number;
}

export interface IBudgetExecutionReport {
  periodName: string;
  friendlyName: string;
  startDate: string;
  endDate: string;
  consumos: IConsumosSummary;
  ahorrosInversiones: IExecutionItem[];
  deudasTarjetas: IExecutionItem[];
  resumenLiquidez: {
    saldoCajaInicialReal: number;
    flujoNetoConsumos: {
      budgeted: number;
      real: number;
    };
    flujoNetoFinanciero: {
      budgeted: number;
      real: number;
    };
    flujoCajaNetoMes: {
      budgeted: number;
      real: number;
    };
    saldoCajaFinal: {
      projected: number;
      real: number;
    };
  };
}

// --- Forecast Reports Interfaces ---

type BudgetDriverDomainType =
  | 'FLAT_PRORATE'
  | 'WEIGHTED_HISTORICAL'
  | 'PERCENTAGE_GROWTH'
  | 'FORWARD_FILL'
  | 'PRIOR_YEAR_ACTUAL';

export interface IBudgetDriverApplyParams {
  fiscalYearId?: string | null;
  accountId: string;
  subRowId?: string | null;
  driverType: BudgetDriverDomainType;
  annualTotal?: number | null;
  growthPercentage?: number | null;
  sourcePeriodId?: string | null;
}
