import { AccountEntity } from '@/accounts/infrastructure/persistence/entities/account.entity';
import { Account, JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
import { JournalEntryEntity } from '@/ledger/infrastructure/persistence/entities/journal-entry.entity';
import { TransactionEntity } from '@/ledger/infrastructure/persistence/entities/transaction.entity';
import { LedgerMapper } from '@/ledger/infrastructure/persistence/mappers/ledger.mapper';

describe('LedgerMapper', () => {
  it('toDomainAccount maps AccountEntity and normalizes nullable and boolean fields', () => {
    const entity = {
      id: 'acc-1',
      userId: 'user-1',
      name: 'Visa Itaú',
      type: 'LIABILITY',
      currencyId: 'cur-pyg',
      parentId: undefined as unknown as string | null,
      status: 'ACTIVE',
      metadata: { digits: '1234' },
      systemRole: undefined as unknown as null,
      isCashOrBank: 0 as unknown as boolean,
      isControlAccount: 1 as unknown as boolean,
      controlType: 'CREDIT_CARD',
    } as AccountEntity;

    const domain = LedgerMapper.toDomainAccount(entity);

    expect(domain).toBeInstanceOf(Account);
    expect(domain).toEqual({
      id: 'acc-1',
      userId: 'user-1',
      name: 'Visa Itaú',
      type: 'LIABILITY',
      currencyId: 'cur-pyg',
      parentId: null,
      status: 'ACTIVE',
      metadata: { digits: '1234' },
      systemRole: null,
      isCashOrBank: false,
      isControlAccount: true,
      controlType: 'CREDIT_CARD',
    });
  });

  it('toDomainJournalEntry converts string/decimal numeric fields to JS numbers', () => {
    const entity = {
      id: 'je-1',
      transactionId: 'tx-1',
      accountId: 'acc-1',
      entryType: 'DEBIT',
      amount: '10.5000' as unknown as number,
      amountBase: '78750.0000' as unknown as number,
      rateAtDate: '7500.0000' as unknown as number,
    } as JournalEntryEntity;

    const domain = LedgerMapper.toDomainJournalEntry(entity);

    expect(domain).toBeInstanceOf(JournalEntry);
    expect(domain).toEqual({
      id: 'je-1',
      accountId: 'acc-1',
      entryType: 'DEBIT',
      amount: 10.5,
      amountBase: 78750,
      rateAtDate: 7500,
    });
  });

  it('toDomainTransaction maps entries and preserves origin metadata', () => {
    const createdAt = new Date('2026-08-15T12:00:00Z');
    const entity = {
      id: 'tx-1',
      userId: 'user-1',
      accountingDate: '2026-08-15',
      description: 'Compra',
      originModule: 'CREDIT_CARD',
      originEntityId: 'card-1',
      createdAt,
      entries: [
        {
          id: 'je-1',
          transactionId: 'tx-1',
          accountId: 'acc-exp',
          entryType: 'DEBIT',
          amount: 100,
          amountBase: 100,
          rateAtDate: 1,
        } as JournalEntryEntity,
        {
          id: 'je-2',
          transactionId: 'tx-1',
          accountId: 'acc-cc',
          entryType: 'CREDIT',
          amount: 100,
          amountBase: 100,
          rateAtDate: 1,
        } as JournalEntryEntity,
      ],
    } as TransactionEntity;

    const domain = LedgerMapper.toDomainTransaction(entity);

    expect(domain).toBeInstanceOf(Transaction);
    expect(domain.id).toBe('tx-1');
    expect(domain.originModule).toBe('CREDIT_CARD');
    expect(domain.originEntityId).toBe('card-1');
    expect(domain.createdAt).toBe(createdAt);
    expect(domain.entries).toHaveLength(2);
    expect(domain.isBalanced()).toBe(true);
  });

  it('toDomainTransaction handles missing entries relation safely', () => {
    const entity = {
      id: 'tx-2',
      userId: 'user-1',
      accountingDate: '2026-08-15',
      description: 'No entries loaded',
      originModule: 'MANUAL',
      originEntityId: undefined as unknown as null,
      createdAt: new Date('2026-08-15T12:00:00Z'),
      entries: undefined as unknown as JournalEntryEntity[],
    } as TransactionEntity;

    const domain = LedgerMapper.toDomainTransaction(entity);
    expect(domain.entries).toEqual([]);
    expect(domain.originEntityId).toBeNull();
  });
});
