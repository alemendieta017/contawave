export interface BackupAccountRecord {
  id?: string;
  userId?: string;
  name?: string;
  type?: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  parentId?: string | null;
  currencyId?: string;
  status?: 'ACTIVE' | 'INACTIVE';
  metadata?: Record<string, unknown> | null;
}

export interface BackupBudgetRecord {
  id?: string;
  userId?: string;
  periodId?: string | null;
  name?: string | null;
  accountId?: string | null;
  limit?: number | string | null;
  period?: string | null;
  createdAt?: Date | string;
  updatedAt?: Date | string;
}

export interface BackupTransactionRecord {
  id?: string;
  userId?: string;
  accountingDate?: string;
  date?: string | Date;
  description?: string;
  status?: string;
  reversalOfId?: string | null;
}

export interface BackupJournalEntryRecord {
  id?: string;
  transactionId?: string;
  accountId?: string;
  entryType?: 'DEBIT' | 'CREDIT';
  amount?: number;
  amountBase?: number;
  rateAtDate?: number;
}

export interface BackupData {
  accounts: BackupAccountRecord[];
  budgets: BackupBudgetRecord[];
  transactions: BackupTransactionRecord[];
  journalEntries: BackupJournalEntryRecord[];
}

export abstract class WorkspaceBackupPort {
  abstract exportUserData(userId: string): Promise<BackupData>;
  abstract replaceUserData(
    userId: string,
    data: BackupData,
    resolveFallbackCurrencyId: () => Promise<string>,
  ): Promise<void>;
}
