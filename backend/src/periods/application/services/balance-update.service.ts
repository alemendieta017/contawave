import { Injectable } from '@nestjs/common';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import { AccountPeriodBalance, Period, PeriodAccountType } from '../../domain/models/period.model';
import { AccountPeriodBalanceRepository } from '../../domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '../../domain/repositories/period.repository';
import { PeriodAccountSummary, PeriodBalanceQueryPort } from '../ports/period-balance-query.port';

@Injectable()
export class BalanceUpdateService {
  constructor(
    private readonly periodRepository: PeriodRepository,
    private readonly balanceRepository: AccountPeriodBalanceRepository,
    private readonly periodBalanceQuery: PeriodBalanceQueryPort,
  ) {}

  /**
   * Updates period balances for a user starting from a specific transaction date,
   * and propagates changes chronologically to subsequent periods.
   */
  async updateBalances(
    userId: string,
    date: string,
    changes: { accountId: string; debitDiff: number; creditDiff: number }[],
    _bypassLock: boolean = false,
  ): Promise<void> {
    if (changes.length === 0) {
      return;
    }

    // 1. Fetch all periods for this user to avoid N+1 queries during propagation
    const allUserPeriods = await this.periodRepository.findAllByUserOrdered(userId);

    if (allUserPeriods.length === 0) {
      throw new DomainValidationException('No accounting periods configured for this user');
    }

    // 2. Identify the period containing the transaction date
    const targetPeriod = allUserPeriods.find((p) => p.startDate <= date && p.endDate >= date);

    if (!targetPeriod || !targetPeriod.id) {
      throw new DomainValidationException('No accounting period found for the transaction date');
    }

    // 3. Fetch all accounts affected by the changes
    const accountIds = changes.map((c) => c.accountId);
    const accounts = await this.periodBalanceQuery.findUserAccounts(userId, accountIds);
    const accountMap = new Map<string, PeriodAccountSummary>();
    for (const acc of accounts) {
      accountMap.set(acc.id, acc);
    }

    // 4. Group changes by accountId just in case there are multiple entries for the same account
    const groupedChanges = this.groupBalanceChanges(changes);

    // 5. Chronological future periods list
    const futurePeriods = allUserPeriods.filter((p) => p.startDate > targetPeriod.endDate);

    // Pre-fetch existing future period balances in bulk to prevent N+1 queries
    const futureBalanceMap = await this.loadFutureBalanceMap(
      Array.from(groupedChanges.keys()),
      futurePeriods,
    );

    const balancesToSave: AccountPeriodBalance[] = [];

    // 6. Apply and propagate balances for each account
    for (const [accountId, diffs] of groupedChanges.entries()) {
      const account = accountMap.get(accountId);
      if (!account) {
        throw new DomainValidationException(`Account with ID ${accountId} not found`);
      }

      const currentBalance = await this.getOrCreateBalanceForPeriod(
        account,
        targetPeriod,
        allUserPeriods,
      );

      currentBalance.totalDebits = Number(currentBalance.totalDebits) + diffs.debitDiff;
      currentBalance.totalCredits = Number(currentBalance.totalCredits) + diffs.creditDiff;
      currentBalance.closingBalance = AccountPeriodBalance.calculateClosing(
        currentBalance.openingBalance,
        currentBalance.totalDebits,
        currentBalance.totalCredits,
        account.type,
      );

      await this.balanceRepository.save(currentBalance);

      // Roll forward to future periods chronologically
      this.propagateAccountForward(
        accountId,
        account.type,
        Number(currentBalance.closingBalance),
        futurePeriods,
        futureBalanceMap,
        balancesToSave,
      );
    }

    if (balancesToSave.length > 0) {
      await this.balanceRepository.saveMany(balancesToSave);
    }
  }

  private groupBalanceChanges(
    changes: { accountId: string; debitDiff: number; creditDiff: number }[],
  ): Map<string, { debitDiff: number; creditDiff: number }> {
    const groupedChanges = new Map<string, { debitDiff: number; creditDiff: number }>();
    for (const change of changes) {
      const existing = groupedChanges.get(change.accountId) || { debitDiff: 0, creditDiff: 0 };
      groupedChanges.set(change.accountId, {
        debitDiff: existing.debitDiff + change.debitDiff,
        creditDiff: existing.creditDiff + change.creditDiff,
      });
    }
    return groupedChanges;
  }

  private async loadFutureBalanceMap(
    accountIds: string[],
    futurePeriods: Period[],
  ): Promise<Map<string, AccountPeriodBalance>> {
    const futurePeriodIds = futurePeriods
      .map((p) => p.id)
      .filter((id): id is string => Boolean(id));
    const existingFutureBalances =
      futurePeriodIds.length > 0 && accountIds.length > 0
        ? await this.balanceRepository.findByAccountsAndPeriods(accountIds, futurePeriodIds)
        : [];

    const balanceMap = new Map<string, AccountPeriodBalance>();
    for (const fb of existingFutureBalances) {
      balanceMap.set(`${fb.accountId}:${fb.periodId}`, fb);
    }
    return balanceMap;
  }

  private async getOrCreateBalanceForPeriod(
    account: PeriodAccountSummary,
    targetPeriod: Period,
    allUserPeriods: Period[],
  ): Promise<AccountPeriodBalance> {
    const existing = await this.balanceRepository.findOneByAccountAndPeriod(
      account.id,
      targetPeriod.id!,
    );
    if (existing) {
      return existing;
    }

    // Need to find if there was a previous period to inherit the opening balance
    const previousPeriod = allUserPeriods
      .slice()
      .reverse()
      .find((p) => p.startDate < targetPeriod.startDate);

    let inheritedOpening = 0;
    if (previousPeriod?.id) {
      const prevBalance = await this.balanceRepository.findOneByAccountAndPeriod(
        account.id,
        previousPeriod.id,
      );
      if (prevBalance) {
        inheritedOpening = Period.isTemporaryAccount(account.type)
          ? 0
          : Number(prevBalance.closingBalance);
      }
    }

    return new AccountPeriodBalance(
      undefined,
      account.id,
      targetPeriod.id!,
      inheritedOpening,
      0,
      0,
      inheritedOpening,
    );
  }

  private propagateAccountForward(
    accountId: string,
    accountType: PeriodAccountType,
    initialClosing: number,
    futurePeriods: Period[],
    balanceMap: Map<string, AccountPeriodBalance>,
    balancesToSave: AccountPeriodBalance[],
  ): void {
    let previousClosing = initialClosing;

    for (const futurePeriod of futurePeriods) {
      if (!futurePeriod.id) {
        continue;
      }
      const key = `${accountId}:${futurePeriod.id}`;
      let futureBalance = balanceMap.get(key);

      const expectedOpening = Period.isTemporaryAccount(accountType) ? 0 : previousClosing;

      if (!futureBalance) {
        futureBalance = new AccountPeriodBalance(
          undefined,
          accountId,
          futurePeriod.id,
          expectedOpening,
          0,
          0,
          expectedOpening,
        );
        balanceMap.set(key, futureBalance);
      } else {
        futureBalance.openingBalance = expectedOpening;
      }

      futureBalance.closingBalance = AccountPeriodBalance.calculateClosing(
        expectedOpening,
        futureBalance.totalDebits,
        futureBalance.totalCredits,
        accountType,
      );

      balancesToSave.push(futureBalance);
      previousClosing = Number(futureBalance.closingBalance);
    }
  }

  async propagateBalancesFromPeriod(userId: string, periodId: string): Promise<void> {
    // 1. Fetch all periods for this user to avoid N+1 queries during propagation
    const allUserPeriods = await this.periodRepository.findAllByUserOrdered(userId);

    if (allUserPeriods.length === 0) {
      throw new DomainValidationException('No accounting periods configured for this user');
    }

    const targetPeriod = allUserPeriods.find((p) => p.id === periodId);
    if (!targetPeriod || !targetPeriod.id) {
      throw new DomainValidationException('Target period not found');
    }

    // 2. Identify all subsequent periods (future periods starting after this period's endDate)
    const futurePeriods = allUserPeriods.filter((p) => p.startDate > targetPeriod.endDate);

    if (futurePeriods.length === 0) {
      return;
    }

    // 3. Get the current period's closing balance for all accounts that have balance records in that period
    const currentPeriodBalances = await this.balanceRepository.findByPeriod(targetPeriod.id);

    if (currentPeriodBalances.length === 0) {
      return;
    }

    // 4. Fetch all accounts affected
    const accountIds = currentPeriodBalances.map((b) => b.accountId);
    const accounts = await this.periodBalanceQuery.findUserAccounts(userId, accountIds);
    const accountMap = new Map<string, PeriodAccountSummary>();
    for (const acc of accounts) {
      accountMap.set(acc.id, acc);
    }

    // 5. Pre-fetch existing future period balances in bulk to prevent N+1 queries
    const futurePeriodIds = futurePeriods
      .map((p) => p.id)
      .filter((id): id is string => Boolean(id));
    const existingFutureBalances =
      futurePeriodIds.length > 0
        ? await this.balanceRepository.findByAccountsAndPeriods(accountIds, futurePeriodIds)
        : [];

    const balanceMap = new Map<string, AccountPeriodBalance>();
    for (const fb of existingFutureBalances) {
      balanceMap.set(`${fb.accountId}:${fb.periodId}`, fb);
    }

    const balancesToSave: AccountPeriodBalance[] = [];

    // 6. Propagate balance forward for each account
    for (const currentBalance of currentPeriodBalances) {
      const accountId = currentBalance.accountId;
      const account = accountMap.get(accountId);
      if (!account) {
        continue;
      }

      this.propagateAccountForward(
        accountId,
        account.type,
        Number(currentBalance.closingBalance),
        futurePeriods,
        balanceMap,
        balancesToSave,
      );
    }

    if (balancesToSave.length > 0) {
      await this.balanceRepository.saveMany(balancesToSave);
    }
  }
}
