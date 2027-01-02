import {
  Loan,
  LoanAllocationWithParent,
  LoanChargeColumn,
  LoanChargeColumnKind,
  LoanExtraCharge,
  LoanInstallment,
  LoanInstallmentWithParent,
  LoanPaymentAllocation,
  LoanPrincipalAdjustment,
  LoanStatus,
  LoanTransactionRef,
  PlanCalculatorMeta,
} from '../models/loan.model';

export interface CreateLoanRecordInput {
  userId: string;
  name: string;
  currencyId: string;
  initialPrincipal: number;
  annualRate: number;
  isEstimated?: boolean;
  calculatorMetaJson?: PlanCalculatorMeta | null;
  openingDate: string;
  startInstallmentNumber: number;
  totalInstallmentsCount: number;
  liabilityAccountId: string;
  defaultPaymentAccountId: string | null;
  initialTransactionId: string;
  status: LoanStatus;
}

export interface UpdateLoanRecordInput {
  name?: string;
  annualRate?: number;
  isEstimated?: boolean;
  calculatorMetaJson?: PlanCalculatorMeta | null;
  initialPrincipal?: number;
  initialTransactionId?: string;
  defaultPaymentAccountId?: string | null;
  totalInstallmentsCount?: number;
  status?: LoanStatus;
}

export interface SaveLoanChargeColumnInput {
  id?: string;
  loanId: string;
  name: string;
  expenseAccountId: string;
  isActive: boolean;
  sortOrder: number;
  chargeKind?: LoanChargeColumnKind;
  ruleValue?: number;
  includedInPayment?: boolean;
}

export interface SaveLoanInstallmentInput {
  id?: string;
  loanId: string;
  installmentNumber: number;
  dueDate: string;
  principalAmount: number;
  chargesJson: Record<string, number>;
  manualOverridesJson?: string[];
}

export interface CreateLoanPaymentAllocationInput {
  installmentId: string;
  transactionId: string;
  principalJournalEntryId: string | null;
  allocatedPrincipal: number;
  allocatedChargesJson: Record<string, number>;
  extraChargesJson: LoanExtraCharge[];
  principalAdjustmentsJson: LoanPrincipalAdjustment[];
  paidAt: string;
}

export abstract class LoanRepository {
  abstract findByUser(userId: string): Promise<Loan[]>;
  abstract findById(loanId: string, userId: string): Promise<Loan | null>;
  abstract findLoanTransactionRefs(userId: string, loanId?: string): Promise<LoanTransactionRef[]>;
  abstract setTransactionOriginEntityId(
    transactionId: string,
    originEntityId: string,
  ): Promise<void>;
  abstract createLoan(input: CreateLoanRecordInput): Promise<Loan>;
  abstract updateLoan(loanId: string, userId: string, patch: UpdateLoanRecordInput): Promise<void>;
  abstract saveChargeColumn(input: SaveLoanChargeColumnInput): Promise<LoanChargeColumn>;
  abstract deleteChargeColumn(columnId: string): Promise<void>;
  abstract saveInstallments(inputs: SaveLoanInstallmentInput[]): Promise<LoanInstallment[]>;
  abstract deleteInstallments(installmentIds: string[]): Promise<void>;
  abstract findInstallmentWithLoan(
    installmentId: string,
  ): Promise<LoanInstallmentWithParent | null>;
  abstract findInstallmentsByLoanId(loanId: string): Promise<LoanInstallment[]>;
  abstract createPaymentAllocation(
    input: CreateLoanPaymentAllocationInput,
  ): Promise<LoanPaymentAllocation>;
  abstract findAllocationWithLoan(allocationId: string): Promise<LoanAllocationWithParent | null>;
  abstract deletePaymentAllocation(allocationId: string): Promise<void>;
  abstract findActiveCashFlowInstallments(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<LoanInstallmentWithParent[]>;
  abstract deleteLoanGraph(
    userId: string,
    loanId: string,
    liabilityAccountId: string,
    deleteTransactions?: () => Promise<void>,
  ): Promise<void>;
}
