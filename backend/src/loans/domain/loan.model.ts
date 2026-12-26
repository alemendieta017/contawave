import { LoanInstallmentStatus, LoanStatus } from '@sistema-contable/shared';

export type { LoanInstallmentStatus, LoanStatus };

export interface LoanExtraCharge {
  label: string;
  expenseAccountId: string;
  expenseAccountName?: string | null;
  amount: number;
}

export interface LoanPrincipalAdjustment {
  installmentId: string;
  deltaPrincipal: number;
}

export interface LoanPaymentAllocation {
  id: string;
  installmentId: string;
  transactionId: string;
  principalJournalEntryId: string | null;
  allocatedPrincipal: number;
  allocatedChargesJson: Record<string, number>;
  extraChargesJson: LoanExtraCharge[];
  principalAdjustmentsJson: LoanPrincipalAdjustment[];
  paidAt: string;
  paymentAccountId?: string | null;
  paymentAccountName?: string | null;
  createdAt?: Date | string;
}

export interface LoanChargeColumn {
  id: string;
  loanId: string;
  name: string;
  expenseAccountId: string;
  expenseAccountName?: string | null;
  isActive: boolean;
  sortOrder: number;
  createdAt?: Date | string;
}

export interface LoanInstallment {
  id: string;
  loanId: string;
  installmentNumber: number;
  dueDate: string;
  principalAmount: number;
  chargesJson: Record<string, number>;
  allocations: LoanPaymentAllocation[];
  createdAt?: Date | string;
}

export interface LoanTransactionEntryView {
  accountId: string;
  accountName: string;
  entryType: 'DEBIT' | 'CREDIT';
  amount: number;
}

export interface LoanTransactionView {
  id: string;
  accountingDate: string;
  description: string;
  entries: LoanTransactionEntryView[];
}

export interface LoanCurrencyView {
  id: string;
  code: string;
  symbol: string;
  decimalPlaces: number;
  rateToBase: number;
}

export interface Loan {
  id: string;
  userId: string;
  name: string;
  currencyId: string;
  currency?: LoanCurrencyView | null;
  initialPrincipal: number;
  annualRate: number;
  openingDate: string;
  startInstallmentNumber: number;
  totalInstallmentsCount: number;
  liabilityAccountId: string;
  liabilityAccountName?: string | null;
  defaultPaymentAccountId: string | null;
  defaultPaymentAccountName?: string | null;
  initialTransactionId: string;
  initialTransaction?: LoanTransactionView | null;
  status: LoanStatus;
  chargeColumns: LoanChargeColumn[];
  installments: LoanInstallment[];
  createdAt: Date | string;
  updatedAt?: Date | string;
}

export interface LoanInstallmentWithParent extends LoanInstallment {
  loan: Loan;
}

export interface LoanAllocationWithParent extends LoanPaymentAllocation {
  installment: LoanInstallment & { loan: Loan };
}

export interface LoanTransactionRef {
  id: string;
  originEntityId: string | null;
}
