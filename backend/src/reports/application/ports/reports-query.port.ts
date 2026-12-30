import {
  CashFlowDirection,
  ControlAccountType,
  FlowIntention,
  SystemRole,
} from '@sistema-contable/shared';

export type ReportAccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export interface ReportPeriodRecord {
  id: string;
  userId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: 'OPEN' | 'CLOSED' | 'PLANNING';
}

export interface ReportAccountRecord {
  id: string;
  userId: string;
  name: string;
  parentId: string | null;
  type: ReportAccountType;
  status: 'ACTIVE' | 'INACTIVE';
  isCashOrBank: boolean;
  systemRole: SystemRole | null;
  isControlAccount: boolean;
  controlType: ControlAccountType | null;
}

export interface ReportPeriodBalanceRecord {
  accountId: string;
  periodId: string;
  openingBalance: number;
  totalDebits: number;
  totalCredits: number;
  closingBalance: number;
}

export interface AccountClosingBalanceRecord {
  accountId: string;
  closingBalance: number;
}

export interface ReportPeriodBalanceWithAccountRecord extends ReportPeriodBalanceRecord {
  account: {
    id: string;
    name: string;
    type: ReportAccountType;
    isCashOrBank: boolean;
  };
}

export interface AccountEntryTypeSum {
  accountId: string;
  entryType: 'DEBIT' | 'CREDIT';
  total: number;
}

export interface ReportCommitmentBreakdownRecord {
  contactId: string;
  contactName: string;
  controlAccountId: string;
  initialAccountingDate: string | null;
  installments: Array<{
    amount: number;
    dueDate: string | null;
    settlements: Array<{
      amount: number;
      settledAt: string;
    }>;
  }>;
}

export interface ReportBudgetItemRecord {
  accountId: string;
  amount: number;
  cashFlowDirection: CashFlowDirection | null;
  flowIntention: FlowIntention | null;
  account: {
    id: string;
    name: string;
    type: ReportAccountType;
    systemRole: SystemRole | null;
    parentId: string | null;
  };
}

interface ReportTransactionEntryRecord {
  accountId: string;
  entryType: 'DEBIT' | 'CREDIT';
  amountBase: number;
  account?: {
    id: string;
    type: ReportAccountType;
    isCashOrBank: boolean;
    controlType: ControlAccountType | null;
  };
}

export interface ReportTransactionRecord {
  id: string;
  accountingDate: string;
  entries: ReportTransactionEntryRecord[];
}

export interface SettlementCategoryMeta {
  transactionId: string;
  categoryAccountId: string;
  controlAccountId: string;
  direction: string;
}

export interface ExcelTransactionRecord {
  id: string;
  accountingDate: string;
  description: string;
  entries: Array<{
    amount: number;
    account: {
      name: string;
      type: ReportAccountType;
      currencyCode: string | null;
    };
  }>;
}

export interface CategoryStatSumRow {
  accountId: string;
  accountName: string;
  sum: number;
}

export interface NetWorthPeriodRawRow {
  period: string;
  date: string;
  assets: number;
  liabilities: number;
}

export interface ReconstructedBalanceRecord {
  accountId: string;
  periodId: string;
  openingBalance: number;
  totalDebits: number;
  totalCredits: number;
  closingBalance: number;
}

export abstract class ReportsQueryPort {
  abstract findPeriodByIdOrName(
    userId: string,
    periodIdOrName: string,
  ): Promise<ReportPeriodRecord | null>;

  abstract findPeriodsByIdsOrNames(
    userId: string,
    periodIdsOrNames: string[],
  ): Promise<ReportPeriodRecord[]>;

  abstract findPeriodContainingDate(
    userId: string,
    date: string,
  ): Promise<ReportPeriodRecord | null>;

  abstract findLatestPeriodBeforeDate(
    userId: string,
    date: string,
  ): Promise<ReportPeriodRecord | null>;

  abstract findLatestClosedPeriod(userId: string): Promise<ReportPeriodRecord | null>;

  abstract findAllPeriodsOrdered(userId: string): Promise<ReportPeriodRecord[]>;

  abstract findPeriodByStartOrName(
    userId: string,
    startDate: string,
    name: string,
  ): Promise<ReportPeriodRecord | null>;

  abstract ensureMonthlyPeriods(
    userId: string,
    periodNames: string[],
  ): Promise<ReportPeriodRecord[]>;

  abstract findUserAccounts(
    userId: string,
    types?: ReportAccountType[],
  ): Promise<ReportAccountRecord[]>;

  abstract findAccountPeriodBalances(periodId: string): Promise<ReportPeriodBalanceRecord[]>;

  abstract findAccountPeriodBalancesWithAccounts(
    periodId: string,
    onlyCashOrBank?: boolean,
  ): Promise<ReportPeriodBalanceWithAccountRecord[]>;

  abstract findLatestCashClosingBalancesBeforeDate(
    userId: string,
    beforeStartDate: string,
    accountIds?: string[],
  ): Promise<AccountClosingBalanceRecord[]>;

  abstract sumJournalEntriesByAccountAndType(
    userId: string,
    options: { startDate?: string; exclusiveStartDate?: string; endDate: string },
  ): Promise<AccountEntryTypeSum[]>;

  abstract findCommitmentsForBreakdown(userId: string): Promise<ReportCommitmentBreakdownRecord[]>;

  abstract findBudgetItemsForPeriod(
    userId: string,
    periodId: string,
  ): Promise<ReportBudgetItemRecord[]>;

  abstract findTransactionsWithEntriesInRange(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<ReportTransactionRecord[]>;

  abstract findSettlementCategoryMetaByTransactionIds(
    txIds: string[],
  ): Promise<SettlementCategoryMeta[]>;

  abstract findExcludedCardStructuralTxIds(userId: string): Promise<Set<string>>;

  abstract findAllTransactionsWithEntriesOrdered(
    userId: string,
  ): Promise<ReportTransactionRecord[]>;

  abstract deleteAllAccountPeriodBalancesForUser(userId: string): Promise<void>;

  abstract saveReconstructedBalances(balances: ReconstructedBalanceRecord[]): Promise<void>;

  abstract sumCategoryEntries(
    userId: string,
    startDate: string,
    endDate: string,
    accountType: 'INCOME' | 'EXPENSE',
    entryType: 'DEBIT' | 'CREDIT',
  ): Promise<CategoryStatSumRow[]>;

  abstract getNetWorthHistory(
    userId: string,
    startPeriod?: string,
    endPeriod?: string,
  ): Promise<NetWorthPeriodRawRow[]>;

  abstract findTransactionsForExcelExport(userId: string): Promise<ExcelTransactionRecord[]>;
}
