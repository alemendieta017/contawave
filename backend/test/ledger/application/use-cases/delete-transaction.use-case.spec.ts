import { DeleteTransactionUseCase } from '@/ledger/application/use-cases/delete-transaction.use-case';
import { CreditCardReviewPort } from '@/ledger/application/ports/credit-card-review.port';
import { Account, JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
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
  let ccReviewPortMock: jest.Mocked<CreditCardReviewPort>;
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

    useCase = new DeleteTransactionUseCase(
      txManagerMock as unknown as TransactionManager,
      ledgerRepoMock,
      ccReviewPortMock,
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
    ledgerRepoMock.findAccountsByIds.mockResolvedValue([
      new Account('acc-exp', userId, 'Comida', 'EXPENSE', 'cur-pyg'),
      new Account('acc-cash', userId, 'Caja', 'ASSET', 'cur-pyg'),
    ]);

    const result = await useCase.execute(userId, txId);

    expect(balanceUpdateMock.updateBalances).toHaveBeenCalledWith(userId, '2026-08-10', [
      { accountId: 'acc-exp', debitDiff: -200, creditDiff: 0 },
      { accountId: 'acc-cash', debitDiff: 0, creditDiff: -200 },
    ]);
    expect(ledgerRepoMock.deleteTransaction).toHaveBeenCalledWith(txId, userId);
    expect(result).toEqual({ id: txId, success: true });
  });

  it('reverses balances and deletes manual non-card transaction without checking CC overrides', async () => {
    const tx = new Transaction(txId, userId, '2026-08-10', 'Manual', [
      new JournalEntry('je-1', 'acc-exp', 'DEBIT', 300, 300),
      new JournalEntry('je-2', 'acc-cash', 'CREDIT', 300, 300),
    ]);
    ledgerRepoMock.findTransactionById.mockResolvedValue(tx);
    ledgerRepoMock.findAccountsByIds.mockResolvedValue([
      new Account('acc-exp', userId, 'Comida', 'EXPENSE', 'cur-pyg'),
      new Account('acc-cash', userId, 'Caja', 'ASSET', 'cur-pyg'),
    ]);

    const result = await useCase.execute(userId, txId);

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'SERIALIZABLE',
    });
    expect(ccReviewPortMock.getCycleOverridePeriod).not.toHaveBeenCalled();
    expect(balanceUpdateMock.updateBalances).toHaveBeenCalledWith(userId, '2026-08-10', [
      { accountId: 'acc-exp', debitDiff: -300, creditDiff: 0 },
      { accountId: 'acc-cash', debitDiff: 0, creditDiff: -300 },
    ]);
    expect(ledgerRepoMock.deleteTransaction).toHaveBeenCalledWith(txId, userId);
    expect(ccReviewPortMock.findCardsWithStatementsByLiabilityAccounts).not.toHaveBeenCalled();
    expect(result).toEqual({ id: txId, success: true });
  });

  it('reads cycle override BEFORE deleting transaction and triggers CC review when card account is touched', async () => {
    const callOrder: string[] = [];
    const tx = new Transaction(txId, userId, '2026-08-10', 'Card expense', [
      new JournalEntry('je-1', 'acc-exp', 'DEBIT', 150, 150),
      new JournalEntry('je-2', 'acc-cc', 'CREDIT', 150, 150),
    ]);
    ledgerRepoMock.findTransactionById.mockResolvedValue(tx);
    ledgerRepoMock.findAccountsByIds.mockResolvedValue([
      new Account('acc-exp', userId, 'Comida', 'EXPENSE', 'cur-pyg'),
      new Account(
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
      ),
    ]);
    ccReviewPortMock.getCycleOverridePeriod.mockImplementation(async () => {
      callOrder.push('getCycleOverridePeriod');
      return '2026-08';
    });
    ledgerRepoMock.deleteTransaction.mockImplementation(async () => {
      callOrder.push('deleteTransaction');
    });
    ccReviewPortMock.findCardsWithStatementsByLiabilityAccounts.mockImplementation(async () => {
      callOrder.push('findCardsWithStatements');
      return [];
    });

    await useCase.execute(userId, txId);

    expect(callOrder).toEqual([
      'getCycleOverridePeriod',
      'deleteTransaction',
      'findCardsWithStatements',
    ]);
  });
});
