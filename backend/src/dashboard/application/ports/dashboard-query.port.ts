import { AccountType } from '@sistema-contable/shared';

export interface DashboardPeriodRecord {
  id: string;
  name: string;
}

export interface DashboardTransactionEntryRecord {
  id: string;
  entryType: 'DEBIT' | 'CREDIT';
  amountBase: number;
  account?: {
    name: string;
    type: AccountType;
  } | null;
}

export interface DashboardTransactionRecord {
  id: string;
  accountingDate: string;
  description: string;
  entries: DashboardTransactionEntryRecord[];
}

export abstract class DashboardQueryPort {
  abstract findPeriodByUserAndName(
    userId: string,
    name: string,
  ): Promise<DashboardPeriodRecord | null>;

  abstract findRecentTransactions(
    userId: string,
    limit: number,
  ): Promise<DashboardTransactionRecord[]>;
}
