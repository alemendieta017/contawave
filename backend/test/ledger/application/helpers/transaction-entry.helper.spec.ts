import {
  buildValidatedJournalEntries,
  collectCreditCardTouches,
  formatSavedTransactionResponse,
} from '@/ledger/application/helpers/transaction-entry.helper';
import { Account, JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('transaction-entry.helper', () => {
  const activeAccount: Account = {
    id: 'acc-1',
    userId: 'user-1',
    name: 'Caja',
    type: 'ASSET',
    currencyId: 'curr-1',
    status: 'ACTIVE',
    isCashOrBank: true,
    controlType: null,
  } as Account;

  it('builds validated journal entries and converts amounts using rateMap', async () => {
    const ledgerRepo = {
      findAccountForUpdate: jest.fn().mockResolvedValue(activeAccount),
    } as unknown as LedgerRepository;

    const rateMap = new Map<string, number>([['curr-1', 7500]]);
    const result = await buildValidatedJournalEntries(
      ledgerRepo,
      'user-1',
      [{ accountId: 'acc-1', entryType: 'DEBIT', amount: 10 }],
      rateMap,
    );

    expect(result.journalEntries).toHaveLength(1);
    expect(result.journalEntries[0].amountBase).toBe(75000);
    expect(result.journalEntries[0].rateAtDate).toBe(7500);
    expect(result.accountsById.get('acc-1')).toBe(activeAccount);
  });

  it('throws EntityNotFoundException when account does not exist', async () => {
    const ledgerRepo = {
      findAccountForUpdate: jest.fn().mockResolvedValue(null),
    } as unknown as LedgerRepository;

    await expect(
      buildValidatedJournalEntries(
        ledgerRepo,
        'user-1',
        [{ accountId: 'missing', entryType: 'DEBIT', amount: 10 }],
        new Map(),
      ),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('collects credit card touches with optional overridePeriod', () => {
    const entries = [new JournalEntry('je-1', 'acc-1', 'DEBIT', 100, 100, 1)];
    const accountsById = new Map<string, Account>([['acc-1', activeAccount]]);

    expect(collectCreditCardTouches(entries, accountsById, '2026-03-01')).toEqual([
      { account: activeAccount, accountingDate: '2026-03-01' },
    ]);
    expect(collectCreditCardTouches(entries, accountsById, '2026-03-01', '2026-04')).toEqual([
      { account: activeAccount, accountingDate: '2026-03-01', overridePeriod: '2026-04' },
    ]);
  });

  it('formats saved transaction response with numeric amounts', () => {
    const tx = new Transaction('tx-1', 'user-1', '2026-03-01', 'Pago', [
      new JournalEntry('je-1', 'acc-1', 'DEBIT', 100, 100, 1),
    ]);

    expect(formatSavedTransactionResponse(tx)).toEqual({
      id: 'tx-1',
      accountingDate: '2026-03-01',
      description: 'Pago',
      entries: [
        {
          id: 'je-1',
          accountId: 'acc-1',
          entryType: 'DEBIT',
          amount: 100,
          amountBase: 100,
          rateAtDate: 1,
        },
      ],
    });
  });
});
