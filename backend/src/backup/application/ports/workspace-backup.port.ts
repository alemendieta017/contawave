export interface BackupData {
  accounts: any[];
  budgets: any[];
  transactions: any[];
  journalEntries: any[];
}

export abstract class WorkspaceBackupPort {
  abstract exportUserData(userId: string): Promise<BackupData>;
  abstract replaceUserData(
    userId: string,
    data: BackupData,
    resolveFallbackCurrencyId: () => Promise<string>,
  ): Promise<void>;
}
