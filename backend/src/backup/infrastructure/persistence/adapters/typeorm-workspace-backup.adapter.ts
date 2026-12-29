import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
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

    await this.clearUserData(entityManager, userId);
    await this.restoreAccounts(entityManager, userId, data.accounts, resolveFallbackCurrencyId);
    await this.restoreBudgets(entityManager, userId, data.budgets || []);
    const skippedLegacyTxIds = await this.restoreTransactions(
      entityManager,
      userId,
      data.transactions,
    );
    await this.restoreJournalEntries(entityManager, data.journalEntries || [], skippedLegacyTxIds);
  }

  private async clearUserData(entityManager: EntityManager, userId: string): Promise<void> {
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
  }

  private async restoreAccounts(
    entityManager: EntityManager,
    userId: string,
    accounts: BackupData['accounts'],
    resolveFallbackCurrencyId: () => Promise<string>,
  ): Promise<void> {
    let cachedFallbackCurrencyId: string | null = null;
    for (const acc of accounts) {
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
  }

  private async restoreBudgets(
    entityManager: EntityManager,
    userId: string,
    budgets: NonNullable<BackupData['budgets']>,
  ): Promise<void> {
    for (const b of budgets) {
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
  }

  private async restoreTransactions(
    entityManager: EntityManager,
    userId: string,
    transactions: BackupData['transactions'],
  ): Promise<Set<string>> {
    // Ignore legacy REVERSED / reversal rows from old backups
    const skippedLegacyTxIds = new Set<string>();
    for (const tx of transactions) {
      if (tx.status === 'REVERSED' || Boolean(tx.reversalOfId)) {
        if (tx.id) skippedLegacyTxIds.add(tx.id);
        continue;
      }
      const fallbackDate = tx.date ? new Date(tx.date).toISOString().split('T')[0] : undefined;
      const txEntity = entityManager.create(TransactionEntity, {
        id: tx.id,
        userId,
        accountingDate: tx.accountingDate || fallbackDate,
        description: tx.description,
      });
      await entityManager.save(TransactionEntity, txEntity);
    }
    return skippedLegacyTxIds;
  }

  private async restoreJournalEntries(
    entityManager: EntityManager,
    entries: NonNullable<BackupData['journalEntries']>,
    skippedLegacyTxIds: Set<string>,
  ): Promise<void> {
    for (const entry of entries) {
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
