import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import { ReconstructedBalanceRecord, ReportsQueryPort } from './ports/reports-query.port';

@Injectable()
export class ReconstructBalancesUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly reportsQuery: ReportsQueryPort,
  ) {}

  async execute(userId: string): Promise<{ success: boolean; message: string }> {
    return this.txManager.runInTransaction(
      async () => {
        // 1. Wipe all account period balances for the user
        await this.reportsQuery.deleteAllAccountPeriodBalancesForUser(userId);

        // 2. Fetch all periods for the user ordered chronologically
        const periods = await this.reportsQuery.findAllPeriodsOrdered(userId);

        if (periods.length === 0) {
          return {
            success: true,
            message: 'No periods configured. Balances wiped, but nothing to reconstruct.',
          };
        }

        // 3. Fetch all accounts of the user
        const accounts = await this.reportsQuery.findUserAccounts(userId);

        // 4. Fetch all transactions for the user chronologically
        const transactions = await this.reportsQuery.findAllTransactionsWithEntriesOrdered(userId);

        // Track last closing balance for each account
        const lastClosingBalances = new Map<string, number>();
        const balancesToSave: ReconstructedBalanceRecord[] = [];

        // 5. Chronologically reconstruct balances period by period
        for (const period of periods) {
          // Group journal entries of transactions that fall inside this period's date range
          const periodEntries = transactions
            .filter(
              (t) => t.accountingDate >= period.startDate && t.accountingDate <= period.endDate,
            )
            .flatMap((t) => t.entries);

          const debitsMap = new Map<string, number>();
          const creditsMap = new Map<string, number>();

          for (const entry of periodEntries) {
            if (entry.entryType === 'DEBIT') {
              debitsMap.set(
                entry.accountId,
                (debitsMap.get(entry.accountId) || 0) + Number(entry.amountBase),
              );
            } else {
              creditsMap.set(
                entry.accountId,
                (creditsMap.get(entry.accountId) || 0) + Number(entry.amountBase),
              );
            }
          }

          // For each account, compute and collect balance
          for (const account of accounts) {
            const accountId = account.id;
            const totalDebits = debitsMap.get(accountId) || 0;
            const totalCredits = creditsMap.get(accountId) || 0;

            const isTemporary = account.type === 'INCOME' || account.type === 'EXPENSE';
            const openingBalance = isTemporary ? 0 : lastClosingBalances.get(accountId) || 0;

            const isDebitNature = account.type === 'ASSET' || account.type === 'EXPENSE';
            let closingBalance = 0;
            if (isDebitNature) {
              closingBalance = openingBalance + totalDebits - totalCredits;
            } else {
              closingBalance = openingBalance + totalCredits - totalDebits;
            }

            // Update lastClosingBalances map for subsequent periods
            lastClosingBalances.set(accountId, closingBalance);

            if (openingBalance !== 0 || totalDebits !== 0 || totalCredits !== 0) {
              balancesToSave.push({
                accountId,
                periodId: period.id,
                openingBalance,
                totalDebits,
                totalCredits,
                closingBalance,
              });
            }
          }
        }

        await this.reportsQuery.saveReconstructedBalances(balancesToSave);

        return {
          success: true,
          message: `Balances successfully reconstructed for ${periods.length} periods.`,
        };
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
