import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { CreditCardReviewPort } from '@/ledger/application/ports/credit-card-review.port';
import { UpdateTransactionUseCase } from '@/ledger/application/use-cases/update-transaction.use-case';
import { Account, JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('UpdateTransactionUseCase', () => {
  const userId = 'user-1';
  const txId = 'tx-1';
  let txManagerMock: { runInTransaction: jest.Mock };
  let ledgerRepoMock: jest.Mocked<LedgerRepository>;
  let ccReviewPortMock: jest.Mocked<CreditCardReviewPort>;
  let balanceUpdateMock: { updateBalances: jest.Mock };
  let ensurePeriodMock: { ensurePeriod: jest.Mock };
  let userCurrencyMock: { getRateMapForUser: jest.Mock };
  let useCase: UpdateTransactionUseCase;

  const cashAcc = new Account('acc-cash', userId, 'Banco', 'ASSET', 'cur-pyg');
  const expAcc = new Account('acc-exp', userId, 'Comida', 'EXPENSE', 'cur-pyg');
  const ccAcc = new Account(
    'acc-cc',
    userId,
    'Visa',
    'LIABILITY',
    'cur-pyg',
    null,
    'ACTIVE',
    null,
    null,
    false,
    true,
    'CREDIT_CARD',
  );

  const existingTx = new Transaction(
    txId,
    userId,
    '2026-07-10',
    'Original',
    [
      new JournalEntry('je-old-1', 'acc-exp', 'DEBIT', 100, 100, 1),
      new JournalEntry('je-old-2', 'acc-cash', 'CREDIT', 100, 100, 1),
    ],
    new Date('2026-07-10T10:00:00Z'),
    'MANUAL',
  );

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    ledgerRepoMock = {
      saveTransaction: jest.fn(),
      findTransactionById: jest.fn(),
      deleteTransaction: jest.fn(),
      rebuildTransactionEntries: jest.fn(),
      findAccountForUpdate: jest.fn(),
      findAccountsByIds: jest.fn(),
      findAccountBySystemRoleForUpdate: jest.fn(),
      findAccountByNameForUpdate: jest.fn(),
      findAccountsByUser: jest.fn(),
      createAccount: jest.fn(),
      saveAccount: jest.fn(),
      getCurrencyDecimalPlaces: jest.fn(),
      hasSubledgerLink: jest.fn().mockResolvedValue(null),
    };

    ccReviewPortMock = {
      getCycleOverridePeriod: jest.fn().mockResolvedValue(null),
      findCardsWithStatementsByLiabilityAccounts: jest.fn().mockResolvedValue([]),
      flagStatementsForReview: jest.fn(),
    };

    balanceUpdateMock = { updateBalances: jest.fn().mockResolvedValue(undefined) };
    ensurePeriodMock = { ensurePeriod: jest.fn().mockResolvedValue({ id: 'p-new' }) };
    userCurrencyMock = {
      getRateMapForUser: jest.fn().mockResolvedValue(new Map([['cur-pyg', 1]])),
    };

    useCase = new UpdateTransactionUseCase(
      txManagerMock as unknown as TransactionManager,
      ledgerRepoMock,
      ccReviewPortMock,
      balanceUpdateMock as unknown as BalanceUpdateService,
      ensurePeriodMock as unknown as EnsurePeriodService,
      userCurrencyMock as unknown as UserCurrencyService,
    );
  });

  it('throws DomainValidationException when fewer than 2 entries are provided', async () => {
    await expect(
      useCase.execute(userId, txId, {
        accountingDate: '2026-08-01',
        description: 'Bad',
        entries: [{ accountId: 'acc-exp', entryType: 'DEBIT', amount: 50 }],
      }),
    ).rejects.toThrow(DomainValidationException);
  });

  it('throws EntityNotFoundException when transaction does not exist', async () => {
    ledgerRepoMock.findTransactionById.mockResolvedValue(null);

    await expect(
      useCase.execute(userId, txId, {
        accountingDate: '2026-08-01',
        description: 'Updated',
        entries: [
          { accountId: 'acc-exp', entryType: 'DEBIT', amount: 50 },
          { accountId: 'acc-cash', entryType: 'CREDIT', amount: 50 },
        ],
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('rejects editing sub-ledger owned transactions', async () => {
    const loanTx = new Transaction(
      txId,
      userId,
      '2026-07-10',
      'Loan payment',
      existingTx.entries,
      undefined,
      'LOAN',
      'loan-1',
    );
    ledgerRepoMock.findTransactionById.mockResolvedValue(loanTx);

    await expect(
      useCase.execute(userId, txId, {
        accountingDate: '2026-08-01',
        description: 'Updated',
        entries: [
          { accountId: 'acc-exp', entryType: 'DEBIT', amount: 50 },
          { accountId: 'acc-cash', entryType: 'CREDIT', amount: 50 },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);
    expect(balanceUpdateMock.updateBalances).not.toHaveBeenCalled();
  });

  it('allows updating legacy BALANCE_ADJUSTMENT transactions cleanly', async () => {
    const legacyAdjTx = new Transaction(
      txId,
      userId,
      '2026-07-10',
      'Legacy balance adjustment',
      existingTx.entries,
      undefined,
      'BALANCE_ADJUSTMENT',
    );
    ledgerRepoMock.findTransactionById.mockResolvedValue(legacyAdjTx);
    ledgerRepoMock.findAccountsByIds.mockResolvedValue([expAcc, cashAcc]);
    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id) =>
      id === 'acc-exp' ? expAcc : cashAcc,
    );
    ledgerRepoMock.rebuildTransactionEntries.mockResolvedValue(
      new Transaction(
        txId,
        userId,
        '2026-08-05',
        'Updated legacy adjustment',
        [
          new JournalEntry('je-new-1', 'acc-exp', 'DEBIT', 150, 150, 1),
          new JournalEntry('je-new-2', 'acc-cash', 'CREDIT', 150, 150, 1),
        ],
        undefined,
        'BALANCE_ADJUSTMENT',
      ),
    );

    const result = await useCase.execute(userId, txId, {
      accountingDate: '2026-08-05',
      description: 'Updated legacy adjustment',
      entries: [
        { accountId: 'acc-exp', entryType: 'DEBIT', amount: 150 },
        { accountId: 'acc-cash', entryType: 'CREDIT', amount: 150 },
      ],
    });

    expect(balanceUpdateMock.updateBalances).toHaveBeenNthCalledWith(1, userId, '2026-07-10', [
      { accountId: 'acc-exp', debitDiff: -100, creditDiff: 0 },
      { accountId: 'acc-cash', debitDiff: 0, creditDiff: -100 },
    ]);
    expect(balanceUpdateMock.updateBalances).toHaveBeenNthCalledWith(2, userId, '2026-08-05', [
      { accountId: 'acc-exp', debitDiff: 150, creditDiff: 0 },
      { accountId: 'acc-cash', debitDiff: 0, creditDiff: 150 },
    ]);
    expect(ledgerRepoMock.rebuildTransactionEntries).toHaveBeenCalled();
    expect(result.description).toBe('Updated legacy adjustment');
    expect(result.entries).toHaveLength(2);
  });

  it('reverses old balances, rebuilds entries, applies new balances, and checks CC review when moving from/to card', async () => {
    const cardTx = new Transaction(
      txId,
      userId,
      '2026-07-10',
      'Card purchase',
      [
        new JournalEntry('je-1', 'acc-exp', 'DEBIT', 100, 100, 1),
        new JournalEntry('je-2', 'acc-cc', 'CREDIT', 100, 100, 1),
      ],
      undefined,
      'MANUAL',
    );
    ledgerRepoMock.findTransactionById.mockResolvedValue(cardTx);
    ledgerRepoMock.findAccountsByIds.mockResolvedValue([expAcc, ccAcc]);
    ccReviewPortMock.getCycleOverridePeriod.mockResolvedValue('2026-07');
    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id) =>
      id === 'acc-exp' ? expAcc : cashAcc,
    );
    ledgerRepoMock.rebuildTransactionEntries.mockResolvedValue(
      new Transaction(txId, userId, '2026-08-05', 'Now cash', [
        new JournalEntry('je-new-1', 'acc-exp', 'DEBIT', 250, 250, 1),
        new JournalEntry('je-new-2', 'acc-cash', 'CREDIT', 250, 250, 1),
      ]),
    );

    const result = await useCase.execute(userId, txId, {
      accountingDate: '2026-08-05',
      description: 'Now cash',
      entries: [
        { accountId: 'acc-exp', entryType: 'DEBIT', amount: 250 },
        { accountId: 'acc-cash', entryType: 'CREDIT', amount: 250 },
      ],
    });

    expect(ensurePeriodMock.ensurePeriod).toHaveBeenCalledWith(userId, '2026-08');
    expect(ccReviewPortMock.getCycleOverridePeriod).toHaveBeenCalledWith(txId);
    expect(balanceUpdateMock.updateBalances).toHaveBeenNthCalledWith(1, userId, '2026-07-10', [
      { accountId: 'acc-exp', debitDiff: -100, creditDiff: 0 },
      { accountId: 'acc-cc', debitDiff: 0, creditDiff: -100 },
    ]);
    expect(balanceUpdateMock.updateBalances).toHaveBeenNthCalledWith(2, userId, '2026-08-05', [
      { accountId: 'acc-exp', debitDiff: 250, creditDiff: 0 },
      { accountId: 'acc-cash', debitDiff: 0, creditDiff: 250 },
    ]);
    expect(ccReviewPortMock.findCardsWithStatementsByLiabilityAccounts).toHaveBeenCalledWith(
      userId,
      ['acc-cc'],
    );
    expect(result.description).toBe('Now cash');
    expect(result.entries).toHaveLength(2);
  });

  it('rejects unbalanced replacement entries before rebuilding transaction', async () => {
    ledgerRepoMock.findTransactionById.mockResolvedValue(existingTx);
    ledgerRepoMock.findAccountsByIds.mockResolvedValue([expAcc, cashAcc]);
    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id) =>
      id === 'acc-exp' ? expAcc : cashAcc,
    );

    await expect(
      useCase.execute(userId, txId, {
        accountingDate: '2026-08-05',
        description: 'Unbalanced',
        entries: [
          { accountId: 'acc-exp', entryType: 'DEBIT', amount: 300 },
          { accountId: 'acc-cash', entryType: 'CREDIT', amount: 200 },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);
    expect(ledgerRepoMock.rebuildTransactionEntries).not.toHaveBeenCalled();
  });
});
