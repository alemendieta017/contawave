import { Account } from '../../../accounts/domain/account.model';
import { User } from '../../../auth/domain/user.model';

export abstract class OnboardingLedgerPort {
  abstract findUserForUpdate(userId: string): Promise<User | null>;
  abstract saveAccounts(accounts: Account[]): Promise<Account[]>;
}
