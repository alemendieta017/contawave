import { AccountEntity } from '@/accounts/infrastructure/persistence/entities/account.entity';
import { CommitmentEntity } from '@/commitments/infrastructure/persistence/entities/commitment.entity';
import { CommitmentInstallmentEntity } from '@/commitments/infrastructure/persistence/entities/commitment-installment.entity';
import { CommitmentSettlementEntity } from '@/commitments/infrastructure/persistence/entities/commitment-settlement.entity';
import { ContactEntity } from '@/commitments/infrastructure/persistence/entities/contact.entity';
import { CommitmentPersistenceMapper } from '@/commitments/infrastructure/persistence/mappers/commitment.mapper';
import { JournalEntryEntity } from '@/ledger/infrastructure/persistence/entities/journal-entry.entity';
import { TransactionEntity } from '@/ledger/infrastructure/persistence/entities/transaction.entity';

describe('CommitmentPersistenceMapper', () => {
  it('maps ContactEntity to domain Contact with notes fallback', () => {
    const createdAt = new Date('2026-08-01T10:00:00.000Z');
    const entity = Object.assign(new ContactEntity(), {
      id: 'ct-1',
      userId: 'u-1',
      name: 'Proveedor XYZ',
      notes: undefined,
      createdAt,
    });

    const domain = CommitmentPersistenceMapper.toDomainContact(entity);

    expect(domain.id).toBe('ct-1');
    expect(domain.userId).toBe('u-1');
    expect(domain.name).toBe('Proveedor XYZ');
    expect(domain.notes).toBeNull();
    expect(domain.createdAt).toBe(createdAt);
  });

  it('maps CommitmentSettlementEntity with and without journalEntry account relation', () => {
    const createdAt = new Date('2026-08-10T10:00:00.000Z');
    const withEntry = Object.assign(new CommitmentSettlementEntity(), {
      id: 'set-1',
      installmentId: 'inst-1',
      transactionId: 'tx-1',
      journalEntryId: 'je-1',
      settlementType: 'CASH',
      amount: '250000.5000' as unknown as number,
      settledAt: '2026-08-10',
      createdAt,
      journalEntry: Object.assign(new JournalEntryEntity(), {
        accountId: 'cash-1',
        account: Object.assign(new AccountEntity(), { name: 'Banco Itaú' }),
      }),
    });

    const mapped = CommitmentPersistenceMapper.toDomainSettlement(withEntry);
    expect(mapped.amount).toBe(250000.5);
    expect(mapped.cashAccountId).toBe('cash-1');
    expect(mapped.cashAccountName).toBe('Banco Itaú');

    const withoutEntry = Object.assign(new CommitmentSettlementEntity(), {
      id: 'set-2',
      installmentId: 'inst-1',
      transactionId: 'tx-2',
      journalEntryId: 'je-2',
      settlementType: 'FORGIVEN',
      amount: 100,
      settledAt: '2026-08-11',
      createdAt,
    });
    const mappedNoEntry = CommitmentPersistenceMapper.toDomainSettlement(withoutEntry);
    expect(mappedNoEntry.cashAccountId).toBeNull();
    expect(mappedNoEntry.cashAccountName).toBeNull();
  });

  it('maps CommitmentInstallmentEntity handling null dueDate and missing settlements array', () => {
    const entity = Object.assign(new CommitmentInstallmentEntity(), {
      id: 'inst-1',
      commitmentId: 'com-1',
      installmentNumber: 1,
      dueDate: null,
      amount: '500000.0000' as unknown as number,
    });

    const mapped = CommitmentPersistenceMapper.toDomainInstallment(entity);
    expect(mapped.dueDate).toBeNull();
    expect(mapped.amount).toBe(500000);
    expect(mapped.settlements).toEqual([]);
  });

  it('maps CommitmentEntity with full relations and falls back safely when optional relations are omitted', () => {
    const createdAt = new Date('2026-08-01T10:00:00.000Z');
    const full = Object.assign(new CommitmentEntity(), {
      id: 'com-1',
      userId: 'u-1',
      contactId: 'ct-1',
      direction: 'INFLOW',
      originType: 'CATEGORY',
      description: 'Servicio mensual',
      notes: 'Detalle',
      totalAmount: '1200000.0000' as unknown as number,
      categoryAccountId: 'cat-1',
      cashAccountId: null,
      controlAccountId: 'ctrl-ar',
      initialTransactionId: 'tx-init',
      createdAt,
      contact: Object.assign(new ContactEntity(), { name: 'Cliente A' }),
      categoryAccount: Object.assign(new AccountEntity(), { name: 'Consultoría' }),
      cashAccount: null,
      controlAccount: Object.assign(new AccountEntity(), { name: 'Cuentas por Cobrar' }),
      installments: [
        Object.assign(new CommitmentInstallmentEntity(), {
          id: 'inst-1',
          commitmentId: 'com-1',
          installmentNumber: 1,
          dueDate: '2026-09-01',
          amount: 1200000,
          settlements: [],
        }),
      ],
      initialTransaction: Object.assign(new TransactionEntity(), {
        id: 'tx-init',
        accountingDate: '2026-08-01',
        description: 'Asiento inicial',
        entries: [
          Object.assign(new JournalEntryEntity(), {
            accountId: 'ctrl-ar',
            entryType: 'DEBIT',
            amount: 100,
            amountBase: '1200000.0000' as unknown as number,
            account: Object.assign(new AccountEntity(), { name: 'Cuentas por Cobrar' }),
          }),
          Object.assign(new JournalEntryEntity(), {
            accountId: 'cat-1',
            entryType: 'CREDIT',
            amount: '1200000.0000' as unknown as number,
            amountBase: 0,
            account: undefined,
          }),
        ],
      }),
    });

    const domain = CommitmentPersistenceMapper.toDomainCommitment(full);
    expect(domain.totalAmount).toBe(1200000);
    expect(domain.contactName).toBe('Cliente A');
    expect(domain.categoryAccountName).toBe('Consultoría');
    expect(domain.cashAccountName).toBeNull();
    expect(domain.controlAccountName).toBe('Cuentas por Cobrar');
    expect(domain.installments).toHaveLength(1);
    expect(domain.initialTransaction?.entries).toEqual([
      {
        accountId: 'ctrl-ar',
        accountName: 'Cuentas por Cobrar',
        entryType: 'DEBIT',
        amount: 1200000,
      },
      {
        accountId: 'cat-1',
        accountName: 'Cuenta',
        entryType: 'CREDIT',
        amount: 1200000,
      },
    ]);

    const minimal = Object.assign(new CommitmentEntity(), {
      id: 'com-2',
      userId: 'u-1',
      contactId: 'ct-1',
      direction: 'OUTFLOW',
      originType: 'CAPITAL_ADJUSTMENT',
      description: 'Saldo histórico',
      notes: undefined,
      totalAmount: 500,
      categoryAccountId: undefined,
      cashAccountId: undefined,
      controlAccountId: 'ctrl-ap',
      initialTransactionId: 'tx-2',
      createdAt,
    });
    const minDomain = CommitmentPersistenceMapper.toDomainCommitment(minimal);
    expect(minDomain.contactName).toBe('Contacto');
    expect(minDomain.controlAccountName).toBe('Cuenta de Control');
    expect(minDomain.installments).toEqual([]);
    expect(minDomain.initialTransaction).toBeNull();
  });
});
