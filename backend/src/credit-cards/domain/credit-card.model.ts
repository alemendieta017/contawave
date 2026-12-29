import {
  CreditCardBalanceAdjustmentMetaDto,
  CreditCardClosingChargeItemDto,
  CreditCardInstallmentPlanStatus,
  CreditCardInstallmentStatus,
  CreditCardStatus,
  SystemRole,
  TransactionOriginModule,
} from '@sistema-contable/shared';

export type {
  CreditCardBalanceAdjustmentMetaDto,
  CreditCardClosingChargeItemDto,
  CreditCardInstallmentPlanStatus,
  CreditCardInstallmentStatus,
  CreditCardStatus,
  TransactionOriginModule,
};

export interface InstallmentTerminationSnapshot {
  affectedInstallments: Array<{
    id: string;
    installmentNumber: number;
    previousStatus: 'SCHEDULED';
  }>;
}

export interface CreditCardCurrencyRef {
  id: string;
  code: string;
  symbol: string;
  decimalPlaces: number;
  rateToBase: number;
}

export interface CreditCardLiabilityAccountRef {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface CreditCardStatement {
  id: string;
  creditCardId: string;
  statementPeriod: string;
  closingDate: string;
  dueDate: string;
  nextClosingDate: string | null;
  nextDueDate: string | null;
  minimumPayment: number | null;
  closingChargesJson: CreditCardClosingChargeItemDto[];
  closingChargesTransactionId: string | null;
  balanceAdjustmentMetaJson: CreditCardBalanceAdjustmentMetaDto | null;
  balanceAdjustmentTransactionId: string | null;
  closedAt: Date | null;
  closedByCatchup: boolean;
  needsReview: boolean;
  lastClosedTotal: number | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CreditCardInstallment {
  id: string;
  planId: string;
  installmentNumber: number;
  targetStatementPeriod: string;
  principalAmount: number;
  interestAmount: number;
  interestTransactionId: string | null;
  absorbedByCatchup: boolean;
  status: CreditCardInstallmentStatus;
}

export interface CreditCardInstallmentPlan {
  id: string;
  creditCardId: string;
  purchaseTransactionId: string;
  description: string;
  categoryAccountId: string;
  categoryAccountName?: string | null;
  interestExpenseAccountId: string | null;
  interestExpenseAccountName?: string | null;
  purchaseDate: string;
  totalCapital: number;
  startInstallmentNumber: number;
  installmentsCount: number;
  withInterest: boolean;
  isPreexisting: boolean;
  status: CreditCardInstallmentPlanStatus;
  terminatedAtDate: string | null;
  terminatedStatementPeriod: string | null;
  acceleratedCapitalAmount: number | null;
  refundedBilledCapital: number | null;
  decayFeeTransactionId: string | null;
  refundTransactionId: string | null;
  terminationSnapshotJson: InstallmentTerminationSnapshot | null;
  installments?: CreditCardInstallment[];
  createdAt?: Date;
}

export interface CreditCardTransactionCycleOverride {
  id: string;
  creditCardId: string;
  transactionId: string;
  targetStatementPeriod: string;
  createdAt?: Date;
}

export interface CreditCardPaymentPlanItem {
  id: string;
  creditCardId: string;
  duePeriod: string;
  plannedUsage: number;
  plannedPayment: number | null;
  updatedAt?: Date;
}

export interface CreditCard {
  id: string;
  userId: string;
  name: string;
  currencyId: string;
  liabilityAccountId: string;
  defaultClosingDay: number;
  defaultDueDay: number;
  creditLimit: number | null;
  openingDate: string;
  openingTransactionId: string | null;
  status: CreditCardStatus;
  currency?: CreditCardCurrencyRef;
  liabilityAccount?: CreditCardLiabilityAccountRef;
  statements?: CreditCardStatement[];
  installmentPlans?: CreditCardInstallmentPlan[];
  createdAt?: Date;
  updatedAt?: Date;
}

export interface CardLedgerEntryInput {
  accountId: string;
  entryType: 'DEBIT' | 'CREDIT';
  amount: number;
  amountBase?: number;
  rateAtDate?: number;
  account?: {
    name?: string | null;
    isCashOrBank?: boolean;
    systemRole?: SystemRole | null;
  } | null;
}

export interface CardLedgerTransactionInput {
  id: string;
  userId?: string;
  accountingDate: string;
  description: string;
  originModule?: TransactionOriginModule;
  originEntityId?: string | null;
  entries: CardLedgerEntryInput[];
}
