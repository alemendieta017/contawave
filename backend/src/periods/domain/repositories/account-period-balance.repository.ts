import { AccountPeriodBalance } from '../models/period.model';

export abstract class AccountPeriodBalanceRepository {
  abstract findOneByAccountAndPeriod(
    accountId: string,
    periodId: string,
  ): Promise<AccountPeriodBalance | null>;
  abstract findByPeriod(periodId: string): Promise<AccountPeriodBalance[]>;
  abstract findByAccountsAndPeriods(
    accountIds: string[],
    periodIds: string[],
  ): Promise<AccountPeriodBalance[]>;
  abstract save(balance: AccountPeriodBalance): Promise<AccountPeriodBalance>;
  abstract saveMany(balances: AccountPeriodBalance[]): Promise<AccountPeriodBalance[]>;
}
