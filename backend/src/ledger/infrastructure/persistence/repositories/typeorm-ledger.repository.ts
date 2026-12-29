import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  Account,
  JournalEntry,
  SystemRole,
  Transaction,
  TransactionOriginModule,
} from '../../../domain/models/ledger.model';
import {
  CreateLedgerAccountInput,
  LedgerRepository,
} from '../../../domain/repositories/ledger.repository';
import { JournalEntryEntity } from '../entities/journal-entry.entity';
import { TransactionEntity } from '../entities/transaction.entity';
import { LedgerMapper } from '../mappers/ledger.mapper';

@Injectable()
export class TypeOrmLedgerRepository extends LedgerRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async saveTransaction(transaction: Transaction): Promise<Transaction> {
    const manager = this.txManager.getManager();
    const txEntity = manager.create(TransactionEntity, {
      ...(transaction.id ? { id: transaction.id } : {}),
      userId: transaction.userId,
      accountingDate: transaction.accountingDate,
      description: transaction.description,
      originModule: transaction.originModule ?? 'MANUAL',
      originEntityId: transaction.originEntityId ?? null,
    });
    const savedTx = await manager.save(TransactionEntity, txEntity);

    const savedEntries: JournalEntryEntity[] = [];
    for (const entry of transaction.entries) {
      const entryEntity = manager.create(JournalEntryEntity, {
        transactionId: savedTx.id,
        accountId: entry.accountId,
        entryType: entry.entryType,
        amount: entry.amount,
        amountBase: entry.amountBase,
        rateAtDate: entry.rateAtDate,
      });
      const savedEntry = await manager.save(JournalEntryEntity, entryEntity);
      savedEntries.push(savedEntry);
    }

    savedTx.entries = savedEntries;
    return LedgerMapper.toDomainTransaction(savedTx);
  }

  async findTransactionById(id: string, userId: string): Promise<Transaction | null> {
    const entity = await this.txManager.getManager().findOne(TransactionEntity, {
      where: { id, userId },
      relations: ['entries'],
    });
    return entity ? LedgerMapper.toDomainTransaction(entity) : null;
  }

  async deleteTransaction(id: string, userId: string): Promise<void> {
    const manager = this.txManager.getManager();
    const tx = await manager.findOne(TransactionEntity, {
      where: { id, userId },
    });
    if (tx) {
      await manager.remove(TransactionEntity, tx);
    }
  }

  async rebuildTransactionEntries(
    userId: string,
    transactionId: string,
    entries: JournalEntry[],
    newDescription?: string,
    newAccountingDate?: string,
  ): Promise<Transaction> {
    const manager = this.txManager.getManager();
    const tx = await manager.findOne(TransactionEntity, {
      where: { id: transactionId, userId },
    });
    if (!tx) {
      throw new Error(`Transaction ${transactionId} not found`);
    }

    await manager.delete(JournalEntryEntity, { transactionId: tx.id });

    if (newDescription !== undefined) {
      tx.description = newDescription;
    }
    if (newAccountingDate !== undefined) {
      tx.accountingDate = newAccountingDate;
    }
    if (newDescription !== undefined || newAccountingDate !== undefined) {
      await manager.save(TransactionEntity, tx);
    }

    const savedEntries: JournalEntryEntity[] = [];
    for (const entry of entries) {
      const entryEntity = manager.create(JournalEntryEntity, {
        transactionId: tx.id,
        accountId: entry.accountId,
        entryType: entry.entryType,
        amount: entry.amount,
        amountBase: entry.amountBase,
        rateAtDate: entry.rateAtDate,
      });
      savedEntries.push(await manager.save(JournalEntryEntity, entryEntity));
    }

    tx.entries = savedEntries;
    return LedgerMapper.toDomainTransaction(tx);
  }

  async findAccountForUpdate(accountId: string, userId: string): Promise<Account | null> {
    const entity = await this.txManager.getManager().findOne(AccountEntity, {
      where: { id: accountId, userId },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? LedgerMapper.toDomainAccount(entity) : null;
  }

  async findAccountsByIds(accountIds: string[], userId: string): Promise<Account[]> {
    if (accountIds.length === 0) {
      return [];
    }
    const entities = await this.txManager.getManager().find(AccountEntity, {
      where: { id: In(accountIds), userId },
    });
    return entities.map((e) => LedgerMapper.toDomainAccount(e));
  }

  async findAccountBySystemRoleForUpdate(
    userId: string,
    role: SystemRole,
  ): Promise<Account | null> {
    const entity = await this.txManager.getManager().findOne(AccountEntity, {
      where: { userId, systemRole: role },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? LedgerMapper.toDomainAccount(entity) : null;
  }

  async findAccountByNameForUpdate(userId: string, name: string): Promise<Account | null> {
    const entity = await this.txManager.getManager().findOne(AccountEntity, {
      where: { userId, name },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? LedgerMapper.toDomainAccount(entity) : null;
  }

  async findAccountsByUser(userId: string): Promise<Account[]> {
    const entities = await this.txManager.getManager().find(AccountEntity, {
      where: { userId },
    });
    return entities.map((e) => LedgerMapper.toDomainAccount(e));
  }

  async createAccount(data: CreateLedgerAccountInput): Promise<Account> {
    const manager = this.txManager.getManager();
    const created = manager.create(AccountEntity, {
      userId: data.userId,
      name: data.name,
      type: data.type,
      currencyId: data.currencyId,
      status: data.status,
      isCashOrBank: data.isCashOrBank,
      systemRole: data.systemRole,
      isControlAccount: data.isControlAccount,
      controlType: data.controlType,
      metadata: data.metadata ?? null,
      parentId: data.parentId ?? null,
    });
    const saved = await manager.save(AccountEntity, created);
    return LedgerMapper.toDomainAccount(saved);
  }

  async saveAccount(account: Account): Promise<Account> {
    const manager = this.txManager.getManager();
    const existing = await manager.findOne(AccountEntity, {
      where: { id: account.id, userId: account.userId },
    });
    if (!existing) {
      throw new Error(`Account ${account.id} not found`);
    }
    existing.status = account.status;
    existing.systemRole = account.systemRole ?? null;
    existing.isControlAccount = account.isControlAccount;
    existing.controlType = account.controlType;
    const saved = await manager.save(AccountEntity, existing);
    return LedgerMapper.toDomainAccount(saved);
  }

  async getCurrencyDecimalPlaces(currencyId: string): Promise<number> {
    const rows = await this.txManager
      .getManager()
      .query<Array<{ decimalPlaces: number }>>(
        `SELECT "decimal_places" AS "decimalPlaces" FROM "currencies" WHERE "id" = $1 LIMIT 1`,
        [currencyId],
      );
    return rows[0]?.decimalPlaces ?? 4;
  }

  async hasSubledgerLink(transactionId: string): Promise<TransactionOriginModule | null> {
    const manager = this.txManager.getManager();
    const [commitmentRows, loanRows, creditCardRows] = await Promise.all([
      manager.query<Array<{ found: number }>>(
        `SELECT 1 AS "found" FROM "commitments" WHERE "initial_transaction_id" = $1
         UNION ALL
         SELECT 1 AS "found" FROM "commitment_settlements" WHERE "transaction_id" = $1
         LIMIT 1`,
        [transactionId],
      ),
      manager.query<Array<{ found: number }>>(
        `SELECT 1 AS "found" FROM "loans" WHERE "initial_transaction_id" = $1
         UNION ALL
         SELECT 1 AS "found" FROM "loan_payment_allocations" WHERE "transaction_id" = $1
         LIMIT 1`,
        [transactionId],
      ),
      manager.query<Array<{ found: number }>>(
        `SELECT 1 AS "found" FROM "credit_cards" WHERE "opening_transaction_id" = $1
         UNION ALL
         SELECT 1 AS "found" FROM "credit_card_installment_plans"
           WHERE "purchase_transaction_id" = $1 OR "decay_fee_transaction_id" = $1 OR "refund_transaction_id" = $1
         UNION ALL
         SELECT 1 AS "found" FROM "credit_card_installments" WHERE "interest_transaction_id" = $1
         UNION ALL
         SELECT 1 AS "found" FROM "credit_card_statements"
           WHERE "closing_charges_transaction_id" = $1 OR "balance_adjustment_transaction_id" = $1
         LIMIT 1`,
        [transactionId],
      ),
    ]);

    if (commitmentRows.length > 0) return 'COMMITMENT';
    if (loanRows.length > 0) return 'LOAN';
    if (creditCardRows.length > 0) return 'CREDIT_CARD';
    return null;
  }
}
