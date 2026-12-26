import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { CurrencyEntity } from '../../../../currencies/infrastructure/persistence/entities/currency.entity';
import { JournalEntryEntity } from '../../../../ledger/infrastructure/persistence/entities/journal-entry.entity';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { BackupData, WorkspaceBackupPort } from '../../../application/ports/workspace-backup.port';

@Injectable()
export class TypeOrmWorkspaceBackupAdapter extends WorkspaceBackupPort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async exportUserData(userId: string): Promise<BackupData> {
    const manager = this.txManager.getManager();
    const accounts = await manager.find(AccountEntity, { where: { userId } });
    const budgets = await manager.query(
      `SELECT id, user_id AS "userId", period_id AS "periodId", name, created_at AS "createdAt", updated_at AS "updatedAt", account_id AS "accountId", "limit", period FROM "budgets" WHERE "user_id" = $1`,
      [userId],
    );
    const transactions = await manager.find(TransactionEntity, { where: { userId } });

    const txIds = transactions.map((t) => t.id);
    let journalEntries: JournalEntryEntity[] = [];
    if (txIds.length > 0) {
      journalEntries = await manager.find(JournalEntryEntity, {
        where: { transactionId: In(txIds) },
      });
    }

    return {
      accounts,
      budgets,
      transactions,
      journalEntries,
    };
  }

  async replaceUserData(
    userId: string,
    data: BackupData,
    resolveFallbackCurrencyId: () => Promise<string>,
  ): Promise<void> {
    const entityManager = this.txManager.getManager();

    // 1. Delete all current data for this user
    const currentTransactions = await entityManager.find(TransactionEntity, {
      where: { userId },
    });
    const currentTxIds = currentTransactions.map((t) => t.id);
    if (currentTxIds.length > 0) {
      await entityManager.delete(JournalEntryEntity, { transactionId: In(currentTxIds) });
      await entityManager.delete(TransactionEntity, currentTxIds);
    }

    await entityManager.query(`DELETE FROM "budgets" WHERE "user_id" = $1`, [userId]);
    await entityManager.delete(AccountEntity, { userId });

    // 2. Restore Accounts
    let cachedFallbackCurrencyId: string | null = null;
    for (const acc of data.accounts) {
      let currencyId = acc.currencyId;
      const currencyExists = await entityManager.findOne(CurrencyEntity, {
        where: { id: currencyId },
      });
      if (!currencyExists) {
        if (!cachedFallbackCurrencyId) {
          cachedFallbackCurrencyId = await resolveFallbackCurrencyId();
        }
        currencyId = cachedFallbackCurrencyId;
      }

      const accountEntity = entityManager.create(AccountEntity, {
        id: acc.id,
        userId,
        name: acc.name,
        type: acc.type,
        parentId: acc.parentId,
        currencyId,
        status: acc.status || 'ACTIVE',
        metadata: acc.metadata,
      });
      await entityManager.save(AccountEntity, accountEntity);
    }

    // 3. Restore Budgets
    for (const b of data.budgets || []) {
      if (b.periodId && b.name) {
        await entityManager.query(
          `INSERT INTO "budgets" ("id", "user_id", "period_id", "name", "account_id", "limit", "period") VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            b.id,
            userId,
            b.periodId,
            b.name,
            b.accountId ?? null,
            b.limit ?? null,
            b.period ?? null,
          ],
        );
      } else {
        await entityManager.query(
          `INSERT INTO "budgets" ("id", "user_id", "account_id", "limit", "period") VALUES ($1, $2, $3, $4, $5)`,
          [b.id, userId, b.accountId ?? null, b.limit ?? null, b.period ?? null],
        );
      }
    }

    // 4. Restore Transactions (ignore legacy REVERSED / reversal rows from old backups)
    const skippedLegacyTxIds = new Set<string>();
    for (const tx of data.transactions) {
      if (tx.status === 'REVERSED' || Boolean(tx.reversalOfId)) {
        if (tx.id) skippedLegacyTxIds.add(tx.id);
        continue;
      }
      const txEntity = entityManager.create(TransactionEntity, {
        id: tx.id,
        userId,
        accountingDate:
          tx.accountingDate ||
          (tx.date ? new Date(tx.date).toISOString().split('T')[0] : undefined),
        description: tx.description,
      });
      await entityManager.save(TransactionEntity, txEntity);
    }

    // 5. Restore Journal Entries
    for (const entry of data.journalEntries || []) {
      if (skippedLegacyTxIds.has(entry.transactionId)) {
        continue;
      }
      const entryEntity = entityManager.create(JournalEntryEntity, {
        id: entry.id,
        transactionId: entry.transactionId,
        accountId: entry.accountId,
        entryType: entry.entryType,
        amount: entry.amount,
        amountBase: entry.amountBase,
        rateAtDate: entry.rateAtDate,
      });
      await entityManager.save(JournalEntryEntity, entryEntity);
    }
  }
}
