import { Account, AccountStatusValue, AccountType, SystemRole } from '../models/account.model';

export abstract class AccountRepository {
  abstract findById(id: string, userId: string): Promise<Account | null>;
  abstract findByIdForUpdate(id: string, userId: string): Promise<Account | null>;
  abstract findBySystemRoleForUpdate(userId: string, role: SystemRole): Promise<Account | null>;
  abstract findByNameAndTypeForUpdate(
    userId: string,
    name: string,
    type: AccountType,
  ): Promise<Account | null>;
  abstract findByUser(userId: string, status?: AccountStatusValue | 'ALL'): Promise<Account[]>;
  abstract save(account: Account): Promise<Account>;
  abstract delete(id: string): Promise<void>;
  abstract countJournalEntries(accountId: string): Promise<number>;
  abstract countChildAccounts(parentId: string): Promise<number>;
}
