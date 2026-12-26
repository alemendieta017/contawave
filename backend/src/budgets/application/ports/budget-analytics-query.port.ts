export type BudgetPeriodStatus = 'OPEN' | 'CLOSED' | 'PLANNING';
export type BudgetAccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export interface BudgetPeriodSummary {
  id: string;
  userId: string;
  name: string;
  startDate: string;
  endDate: string;
  status: BudgetPeriodStatus;
}

export interface BudgetAccountSummary {
  id: string;
  userId: string;
  name: string;
  type: BudgetAccountType;
  parentId: string | null;
  status: 'ACTIVE' | 'INACTIVE';
  isCashOrBank: boolean;
  isControlAccount: boolean;
  systemRole: string | null;
}

export interface BudgetJournalEntryFact {
  entryType: 'DEBIT' | 'CREDIT';
  amount: number;
  accountingDate: string;
}

export abstract class BudgetAnalyticsQueryPort {
  abstract findPeriodByIdAndUser(
    periodId: string,
    userId: string,
  ): Promise<BudgetPeriodSummary | null>;

  abstract findPeriodByUserAndName(
    userId: string,
    name: string,
  ): Promise<BudgetPeriodSummary | null>;

  abstract findAllPeriodsByUser(
    userId: string,
    orderBy?: 'name' | 'startDate',
  ): Promise<BudgetPeriodSummary[]>;

  abstract findPeriodsByNames(userId: string, names: string[]): Promise<BudgetPeriodSummary[]>;

  abstract findPreviousPeriod(
    userId: string,
    currentStartDate: string,
  ): Promise<BudgetPeriodSummary | null>;

  abstract findEligibleBudgetAccounts(
    userId: string,
    accountIds?: string[],
  ): Promise<BudgetAccountSummary[]>;

  abstract findActiveMatrixAccounts(
    userId: string,
    categoryFilter?: string,
  ): Promise<BudgetAccountSummary[]>;

  abstract findAllUserAccounts(userId: string): Promise<BudgetAccountSummary[]>;

  abstract findUserAccountsByIds(
    userId: string,
    accountIds: string[],
  ): Promise<BudgetAccountSummary[]>;

  abstract findUserAccountById(
    userId: string,
    accountId: string,
  ): Promise<BudgetAccountSummary | null>;

  abstract getJournalEntryDebitSumsByDateRange(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<Record<string, number>>;

  abstract getJournalEntrySumsByDateRange(
    userId: string,
    startDate: string,
    endDate: string,
    useBaseAmount?: boolean,
  ): Promise<Record<string, { DEBIT: number; CREDIT: number }>>;

  abstract getAccountJournalEntriesInDateRange(
    userId: string,
    accountId: string,
    startDate: string,
    endDate: string,
  ): Promise<BudgetJournalEntryFact[]>;

  abstract getInitialCashBalanceForPeriod(
    userId: string,
    periodId: string,
    useClosingFallback?: boolean,
  ): Promise<number>;
}
