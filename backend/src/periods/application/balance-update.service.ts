import { Injectable } from '@nestjs/common';
import { DomainValidationException } from '../../shared/domain/exceptions/domain.exception';
import { AccountPeriodBalance, Period } from '../domain/period.model';
import { AccountPeriodBalanceRepository } from '../domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '../domain/repositories/period.repository';
import { PeriodAccountSummary, PeriodBalanceQueryPort } from './ports/period-balance-query.port';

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
    const groupedChanges = new Map<string, { debitDiff: number; creditDiff: number }>();
    for (const change of changes) {
      const existing = groupedChanges.get(change.accountId) || { debitDiff: 0, creditDiff: 0 };
      groupedChanges.set(change.accountId, {
        debitDiff: existing.debitDiff + change.debitDiff,
        creditDiff: existing.creditDiff + change.creditDiff,
      });
    }

    // 5. Chronological future periods list
    const futurePeriods = allUserPeriods.filter((p) => p.startDate > targetPeriod.endDate);

    // Pre-fetch existing future period balances in bulk to prevent N+1 queries
    const futurePeriodIds = futurePeriods
      .map((p) => p.id)
      .filter((id): id is string => Boolean(id));
    const affectedAccountIds = Array.from(groupedChanges.keys());
    const existingFutureBalances =
      futurePeriodIds.length > 0 && affectedAccountIds.length > 0
        ? await this.balanceRepository.findByAccountsAndPeriods(affectedAccountIds, futurePeriodIds)
        : [];

    const futureBalanceMap = new Map<string, AccountPeriodBalance>();
    for (const fb of existingFutureBalances) {
      futureBalanceMap.set(`${fb.accountId}:${fb.periodId}`, fb);
    }

    const balancesToSave: AccountPeriodBalance[] = [];

    // 6. Apply and propagate balances for each account
    for (const [accountId, diffs] of groupedChanges.entries()) {
      const account = accountMap.get(accountId);
      if (!account) {
        throw new DomainValidationException(`Account with ID ${accountId} not found`);
      }

      // Update current period balance
      let currentBalance = await this.balanceRepository.findOneByAccountAndPeriod(
        accountId,
        targetPeriod.id,
      );

      if (!currentBalance) {
        // Need to find if there was a previous period to inherit the opening balance
        const previousPeriod = allUserPeriods
          .slice()
          .reverse()
          .find((p) => p.startDate < targetPeriod.startDate);

        let inheritedOpening = 0;
        if (previousPeriod?.id) {
          const prevBalance = await this.balanceRepository.findOneByAccountAndPeriod(
            accountId,
            previousPeriod.id,
          );
          if (prevBalance) {
            inheritedOpening = Period.isTemporaryAccount(account.type)
              ? 0
              : Number(prevBalance.closingBalance);
          }
        }

        currentBalance = new AccountPeriodBalance(
          undefined,
          accountId,
          targetPeriod.id,
          inheritedOpening,
          0,
          0,
          inheritedOpening,
        );
      }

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
      let previousClosing = Number(currentBalance.closingBalance);

      for (const futurePeriod of futurePeriods) {
        if (!futurePeriod.id) {
          continue;
        }
        const key = `${accountId}:${futurePeriod.id}`;
        let futureBalance = futureBalanceMap.get(key);

        const expectedOpening = Period.isTemporaryAccount(account.type)
          ? 0
          : Number(previousClosing);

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
          futureBalanceMap.set(key, futureBalance);
        } else {
          futureBalance.openingBalance = expectedOpening;
        }

        futureBalance.closingBalance = AccountPeriodBalance.calculateClosing(
          expectedOpening,
          futureBalance.totalDebits,
          futureBalance.totalCredits,
          account.type,
        );

        balancesToSave.push(futureBalance);
        previousClosing = Number(futureBalance.closingBalance);
      }
    }

    if (balancesToSave.length > 0) {
      await this.balanceRepository.saveMany(balancesToSave);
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

      let previousClosing = Number(currentBalance.closingBalance);

      for (const futurePeriod of futurePeriods) {
        if (!futurePeriod.id) {
          continue;
        }
        const key = `${accountId}:${futurePeriod.id}`;
        let futureBalance = balanceMap.get(key);

        const expectedOpening = Period.isTemporaryAccount(account.type) ? 0 : previousClosing;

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
          account.type,
        );

        balancesToSave.push(futureBalance);
        previousClosing = Number(futureBalance.closingBalance);
      }
    }

    if (balancesToSave.length > 0) {
      await this.balanceRepository.saveMany(balancesToSave);
    }
  }
}
