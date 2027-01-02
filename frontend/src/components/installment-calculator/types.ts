import type {
  PlanCalculatorMeta,
  PlanCellOverrideMap,
  PlanChargeRule,
  PlanLever,
  UnifiedPlanResult,
  UnifiedPlanRow,
  UnifiedPlanSummary,
} from '@sistema-contable/shared';

export type UnifiedPlanProduct = 'loan' | 'card';

export interface UnifiedPlanCurrency {
  code: string;
  symbol: string;
  decimalPlaces: number;
}

export interface UnifiedStatementOption {
  period: string;
  label: string;
  closingDate: string;
  dueDate: string;
  isClosed?: boolean;
}

export interface UnifiedPlanState {
  isNew: boolean;
  name: string;
  accountId: string;
  eventDate: string;
  statementPeriod: string;
  firstDue: string;
  startNumber: string;
  count: number;
  pmt: number;
  capital: number;
  rate: number;
  solve: PlanLever;
  typed: Record<PlanLever, boolean>;
  charges: PlanChargeRule[];
  overrides: PlanCellOverrideMap;
  /** Optional DB row IDs aligned by installment index when editing an existing plan */
  rowIds?: Array<string | undefined>;
}

export interface UnifiedPlanComputed {
  plan: UnifiedPlanResult;
  rows: UnifiedPlanRow[];
  summary: UnifiedPlanSummary;
  estimated: boolean;
  startNumber: number;
  effectiveFirstDue: string;
  effectiveRate: number;
  calculatorMeta: PlanCalculatorMeta;
}
