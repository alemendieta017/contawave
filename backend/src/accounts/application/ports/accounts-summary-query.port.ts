import {
  AccountCapabilities,
  AccountType,
  ControlAccountType,
  CurrencySummary,
  SystemRole,
} from '@sistema-contable/shared';

export interface AccountListItem {
  id: string;
  userId: string;
  name: string;
  parentId: string | null;
  type: AccountType;
  currencyId: string;
  currency?: CurrencySummary | null;
  status: 'ACTIVE' | 'INACTIVE';
  isCashOrBank: boolean;
  metadata: Record<string, unknown> | null;
  systemRole: SystemRole | null;
  isControlAccount: boolean;
  controlType: ControlAccountType | null;
  capabilities: AccountCapabilities;
  linkedCreditCardId: string | null;
}

export interface SummaryAccountRow {
  id: string;
  name: string;
  type: AccountType;
  currencyId: string;
  currencyCode: string;
  currencySymbol: string;
  decimalPlaces: number;
  parentId: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  isCashOrBank: boolean;
  systemRole: SystemRole | null;
  isControlAccount: boolean;
  controlType: ControlAccountType | null;
}

export interface SummaryCalculationInputs {
  accounts: SummaryAccountRow[];
  loanIdByLiabilityAccountId: Map<string, string>;
  creditCardIdByLiabilityAccountId: Map<string, string>;
  baseBalances: Map<string, number>;
  incrementalSums: Record<string, { DEBIT: number; CREDIT: number }>;
}

export interface AccountSummaryItem extends SummaryAccountRow {
  rateToBase: number;
  linkedLoanId: string | null;
  linkedCreditCardId: string | null;
  capabilities: AccountCapabilities;
  balance: number;
}

export interface AccountsSummaryResponse {
  netWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  accounts: AccountSummaryItem[];
}

export interface AccountBalanceTransactionEntry {
  accountId: string;
  entryType: 'DEBIT' | 'CREDIT';
  amount: number;
  amountBase: number;
  rateAtDate: number;
}

export interface CreateAccountBalanceTransactionParams {
  userId: string;
  accountingDate: string;
  description: string;
  entries: AccountBalanceTransactionEntry[];
}

export abstract class AccountsSummaryQueryPort {
  abstract listAccountsWithDetails(userId: string, status?: string): Promise<AccountListItem[]>;
  abstract getSummaryCalculationInputs(userId: string): Promise<SummaryCalculationInputs>;
  abstract getAccountEntrySums(
    userId: string,
    accountId: string,
  ): Promise<{ debits: number; credits: number }>;
  abstract createBalanceTransaction(
    params: CreateAccountBalanceTransactionParams,
  ): Promise<{ transactionId: string }>;
}
