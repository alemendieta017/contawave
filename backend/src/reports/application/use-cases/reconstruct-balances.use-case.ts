import { Injectable } from '@nestjs/common';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  ReconstructedBalanceRecord,
  ReportAccountRecord,
  ReportTransactionRecord,
  ReportsQueryPort,
} from '../ports/reports-query.port';

function sumPeriodEntries(
  transactions: ReportTransactionRecord[],
  startDate: string,
  endDate: string,
): { debitsMap: Map<string, number>; creditsMap: Map<string, number> } {
  const debitsMap = new Map<string, number>();
  const creditsMap = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.accountingDate < startDate || tx.accountingDate > endDate) continue;
    for (const entry of tx.entries) {
      const target = entry.entryType === 'DEBIT' ? debitsMap : creditsMap;
      target.set(entry.accountId, (target.get(entry.accountId) || 0) + Number(entry.amountBase));
    }
  }
  return { debitsMap, creditsMap };
}

function buildPeriodBalanceRecords(
  periodId: string,
  accounts: ReportAccountRecord[],
  debitsMap: Map<string, number>,
  creditsMap: Map<string, number>,
  lastClosingBalances: Map<string, number>,
): ReconstructedBalanceRecord[] {
  const records: ReconstructedBalanceRecord[] = [];
  for (const account of accounts) {
    const accountId = account.id;
    const totalDebits = debitsMap.get(accountId) || 0;
    const totalCredits = creditsMap.get(accountId) || 0;
    const isTemporary = account.type === 'INCOME' || account.type === 'EXPENSE';
    const openingBalance = isTemporary ? 0 : lastClosingBalances.get(accountId) || 0;
    const isDebitNature = account.type === 'ASSET' || account.type === 'EXPENSE';
    const closingBalance = isDebitNature
      ? openingBalance + totalDebits - totalCredits
      : openingBalance + totalCredits - totalDebits;

    lastClosingBalances.set(accountId, closingBalance);

    if (openingBalance !== 0 || totalDebits !== 0 || totalCredits !== 0) {
      records.push({
        accountId,
        periodId,
        openingBalance,
        totalDebits,
        totalCredits,
        closingBalance,
      });
    }
  }
  return records;
}

@Injectable()
export class ReconstructBalancesUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly reportsQuery: ReportsQueryPort,
  ) {}

  async execute(userId: string): Promise<{ success: boolean; message: string }> {
    return this.txManager.runInTransaction(
      async () => {
        await this.reportsQuery.deleteAllAccountPeriodBalancesForUser(userId);
        const periods = await this.reportsQuery.findAllPeriodsOrdered(userId);
        if (periods.length === 0) {
          return {
            success: true,
            message: 'No periods configured. Balances wiped, but nothing to reconstruct.',
          };
        }

        const accounts = await this.reportsQuery.findUserAccounts(userId);
        const transactions = await this.reportsQuery.findAllTransactionsWithEntriesOrdered(userId);
        const lastClosingBalances = new Map<string, number>();
        const balancesToSave: ReconstructedBalanceRecord[] = [];

        for (const period of periods) {
          const { debitsMap, creditsMap } = sumPeriodEntries(
            transactions,
            period.startDate,
            period.endDate,
          );
          balancesToSave.push(
            ...buildPeriodBalanceRecords(
              period.id,
              accounts,
              debitsMap,
              creditsMap,
              lastClosingBalances,
            ),
          );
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
