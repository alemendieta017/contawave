import { DeleteTransactionUseCase } from '@/ledger/application/use-cases/delete-transaction.use-case';
import { JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('DeleteTransactionUseCase', () => {
  const userId = 'user-1';
  const txId = 'tx-del-1';
  let txManagerMock: { runInTransaction: jest.Mock };
  let ledgerRepoMock: jest.Mocked<LedgerRepository>;
  let balanceUpdateMock: { updateBalances: jest.Mock };
  let useCase: DeleteTransactionUseCase;

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    ledgerRepoMock = {
      saveTransaction: jest.fn(),
      findTransactionById: jest.fn(),
      deleteTransaction: jest.fn().mockResolvedValue(undefined),
      rebuildTransactionEntries: jest.fn(),
      findAccountForUpdate: jest.fn(),
      findAccountBySystemRoleForUpdate: jest.fn(),
      findAccountByNameForUpdate: jest.fn(),
      findAccountsByUser: jest.fn(),
      createAccount: jest.fn(),
      saveAccount: jest.fn(),
      getCurrencyDecimalPlaces: jest.fn(),
      hasSubledgerLink: jest.fn().mockResolvedValue(null),
    };

    balanceUpdateMock = { updateBalances: jest.fn().mockResolvedValue(undefined) };

    useCase = new DeleteTransactionUseCase(
      txManagerMock as unknown as TransactionManager,
      ledgerRepoMock,
      balanceUpdateMock as unknown as BalanceUpdateService,
    );
  });

  it('throws EntityNotFoundException when transaction is not found', async () => {
    ledgerRepoMock.findTransactionById.mockResolvedValue(null);

    await expect(useCase.execute(userId, txId)).rejects.toThrow(EntityNotFoundException);
    expect(ledgerRepoMock.deleteTransaction).not.toHaveBeenCalled();
  });

  it('rejects deleting sub-ledger owned transactions', async () => {
    const commitmentTx = new Transaction(
      txId,
      userId,
      '2026-08-10',
      'Commitment settlement',
      [
        new JournalEntry('je-1', 'acc-1', 'DEBIT', 50, 50),
        new JournalEntry('je-2', 'acc-2', 'CREDIT', 50, 50),
      ],
      undefined,
      'COMMITMENT',
    );
    ledgerRepoMock.findTransactionById.mockResolvedValue(commitmentTx);

    await expect(useCase.execute(userId, txId)).rejects.toThrow(DomainValidationException);
    expect(ledgerRepoMock.deleteTransaction).not.toHaveBeenCalled();
  });

  it('allows deleting legacy BALANCE_ADJUSTMENT transactions cleanly', async () => {
    const legacyAdjTx = new Transaction(
      txId,
      userId,
      '2026-08-10',
      'Legacy balance adjustment',
      [
        new JournalEntry('je-1', 'acc-exp', 'DEBIT', 200, 200),
        new JournalEntry('je-2', 'acc-cash', 'CREDIT', 200, 200),
      ],
      undefined,
      'BALANCE_ADJUSTMENT',
    );
    ledgerRepoMock.findTransactionById.mockResolvedValue(legacyAdjTx);

    const result = await useCase.execute(userId, txId);

    expect(balanceUpdateMock.updateBalances).toHaveBeenCalledWith(userId, '2026-08-10', [
      { accountId: 'acc-exp', debitDiff: -200, creditDiff: 0 },
      { accountId: 'acc-cash', debitDiff: 0, creditDiff: -200 },
    ]);
    expect(ledgerRepoMock.deleteTransaction).toHaveBeenCalledWith(txId, userId);
    expect(result).toEqual({ id: txId, success: true });
  });

  it('reverses balances and deletes manual transaction', async () => {
    const tx = new Transaction(txId, userId, '2026-08-10', 'Manual', [
      new JournalEntry('je-1', 'acc-exp', 'DEBIT', 300, 300),
      new JournalEntry('je-2', 'acc-cash', 'CREDIT', 300, 300),
    ]);
    ledgerRepoMock.findTransactionById.mockResolvedValue(tx);

    const result = await useCase.execute(userId, txId);

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'SERIALIZABLE',
    });
    expect(balanceUpdateMock.updateBalances).toHaveBeenCalledWith(userId, '2026-08-10', [
      { accountId: 'acc-exp', debitDiff: -300, creditDiff: 0 },
      { accountId: 'acc-cash', debitDiff: 0, creditDiff: -300 },
    ]);
    expect(ledgerRepoMock.deleteTransaction).toHaveBeenCalledWith(txId, userId);
    expect(result).toEqual({ id: txId, success: true });
  });

  it('reverses balances and deletes manual card transaction without cross-module review calls', async () => {
    const tx = new Transaction(txId, userId, '2026-08-10', 'Card expense', [
      new JournalEntry('je-1', 'acc-exp', 'DEBIT', 150, 150),
      new JournalEntry('je-2', 'acc-cc', 'CREDIT', 150, 150),
    ]);
    ledgerRepoMock.findTransactionById.mockResolvedValue(tx);

    const result = await useCase.execute(userId, txId);

    expect(balanceUpdateMock.updateBalances).toHaveBeenCalledWith(userId, '2026-08-10', [
      { accountId: 'acc-exp', debitDiff: -150, creditDiff: 0 },
      { accountId: 'acc-cc', debitDiff: 0, creditDiff: -150 },
    ]);
    expect(ledgerRepoMock.deleteTransaction).toHaveBeenCalledWith(txId, userId);
    expect(result).toEqual({ id: txId, success: true });
  });
});
