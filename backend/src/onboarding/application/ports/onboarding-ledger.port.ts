import { Account } from '../../../accounts/domain/models/account.model';
import { User } from '../../../auth/domain/models/user.model';

export abstract class OnboardingLedgerPort {
  abstract findUserForUpdate(userId: string): Promise<User | null>;
  abstract saveAccounts(accounts: Account[]): Promise<Account[]>;
}
