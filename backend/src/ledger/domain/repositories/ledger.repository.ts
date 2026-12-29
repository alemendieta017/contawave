import {
  Account,
  AccountType,
  ControlAccountType,
  JournalEntry,
  SystemRole,
  Transaction,
  TransactionOriginModule,
} from '../models/ledger.model';

export interface CreateLedgerAccountInput {
  userId: string;
  name: string;
  type: AccountType;
  currencyId: string;
  status: 'ACTIVE' | 'INACTIVE';
  isCashOrBank: boolean;
  systemRole: SystemRole | null;
  isControlAccount: boolean;
  controlType: ControlAccountType | null;
  metadata?: Record<string, unknown> | null;
  parentId?: string | null;
}

export abstract class LedgerRepository {
  abstract saveTransaction(transaction: Transaction): Promise<Transaction>;
  abstract findTransactionById(id: string, userId: string): Promise<Transaction | null>;
  abstract deleteTransaction(id: string, userId: string): Promise<void>;
  abstract rebuildTransactionEntries(
    userId: string,
    transactionId: string,
    entries: JournalEntry[],
    newDescription?: string,
    newAccountingDate?: string,
  ): Promise<Transaction>;
  abstract findAccountForUpdate(accountId: string, userId: string): Promise<Account | null>;
  abstract findAccountsByIds(accountIds: string[], userId: string): Promise<Account[]>;
  abstract findAccountBySystemRoleForUpdate(
    userId: string,
    role: SystemRole,
  ): Promise<Account | null>;
  abstract findAccountByNameForUpdate(userId: string, name: string): Promise<Account | null>;
  abstract findAccountsByUser(userId: string): Promise<Account[]>;
  abstract createAccount(data: CreateLedgerAccountInput): Promise<Account>;
  abstract saveAccount(account: Account): Promise<Account>;
  abstract getCurrencyDecimalPlaces(currencyId: string): Promise<number>;
  abstract hasSubledgerLink(transactionId: string): Promise<TransactionOriginModule | null>;
}
