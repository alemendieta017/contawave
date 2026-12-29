import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { Account, JournalEntry, Transaction } from '../../../domain/models/ledger.model';
import { JournalEntryEntity } from '../entities/journal-entry.entity';
import { TransactionEntity } from '../entities/transaction.entity';

export class LedgerMapper {
  static toDomainAccount(entity: AccountEntity): Account {
    return new Account(
      entity.id,
      entity.userId,
      entity.name,
      entity.type,
      entity.currencyId,
      entity.parentId ?? null,
      entity.status,
      entity.metadata ?? null,
      entity.systemRole ?? null,
      Boolean(entity.isCashOrBank),
      Boolean(entity.isControlAccount),
      entity.controlType ?? null,
    );
  }

  static toDomainJournalEntry(entity: JournalEntryEntity): JournalEntry {
    return new JournalEntry(
      entity.id,
      entity.accountId,
      entity.entryType,
      Number(entity.amount),
      Number(entity.amountBase),
      Number(entity.rateAtDate),
    );
  }

  static toDomainTransaction(entity: TransactionEntity): Transaction {
    const entries = Array.isArray(entity.entries)
      ? entity.entries.map((e) => LedgerMapper.toDomainJournalEntry(e))
      : [];
    return new Transaction(
      entity.id,
      entity.userId,
      entity.accountingDate,
      entity.description,
      entries,
      entity.createdAt,
      entity.originModule,
      entity.originEntityId ?? null,
    );
  }
}
