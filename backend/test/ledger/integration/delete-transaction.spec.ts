import { Test, TestingModule } from '@nestjs/testing';
import { DeleteTransactionUseCase } from '@/ledger/application/use-cases/delete-transaction.use-case';
import { CreditCardReviewPort } from '@/ledger/application/ports/credit-card-review.port';
import { Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('Delete Transaction Integration Tests', () => {
  let useCase: DeleteTransactionUseCase;
  let ledgerRepoMock: jest.Mocked<LedgerRepository>;
  let balanceUpdateServiceMock: { updateBalances: jest.Mock };

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    ledgerRepoMock = {
      saveTransaction: jest.fn(),
      findTransactionById: jest.fn(),
      deleteTransaction: jest.fn().mockResolvedValue(undefined),
      rebuildTransactionEntries: jest.fn(),
      findAccountForUpdate: jest.fn(),
      findAccountsByIds: jest.fn().mockResolvedValue([]),
      findAccountBySystemRoleForUpdate: jest.fn(),
      findAccountByNameForUpdate: jest.fn(),
      findAccountsByUser: jest.fn().mockResolvedValue([]),
      createAccount: jest.fn(),
      saveAccount: jest.fn(),
      getCurrencyDecimalPlaces: jest.fn().mockResolvedValue(2),
      hasSubledgerLink: jest.fn().mockResolvedValue(null),
    };

    const reviewPortMock: jest.Mocked<CreditCardReviewPort> = {
      getCycleOverridePeriod: jest.fn().mockResolvedValue(null),
      findCardsWithStatementsByLiabilityAccounts: jest.fn().mockResolvedValue([]),
      flagStatementsForReview: jest.fn().mockResolvedValue(undefined),
    };

    balanceUpdateServiceMock = {
      updateBalances: jest.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeleteTransactionUseCase,
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
        {
          provide: LedgerRepository,
          useValue: ledgerRepoMock,
        },
        {
          provide: CreditCardReviewPort,
          useValue: reviewPortMock,
        },
        {
          provide: BalanceUpdateService,
          useValue: balanceUpdateServiceMock,
        },
      ],
    }).compile();

    useCase = module.get<DeleteTransactionUseCase>(DeleteTransactionUseCase);
  });

  it('should successfully delete a transaction', async () => {
    const userId = 'user-123';
    const transactionId = 'tx-123';

    const transaction = new Transaction(transactionId, userId, '2026-07-03', 'Buying food', []);
    ledgerRepoMock.findTransactionById.mockResolvedValue(transaction);

    const result = await useCase.execute(userId, transactionId);

    expect(result).toEqual({ id: transactionId, success: true });
    expect(ledgerRepoMock.findTransactionById).toHaveBeenCalledWith(transactionId, userId);
    expect(ledgerRepoMock.deleteTransaction).toHaveBeenCalledWith(transactionId, userId);
  });

  it('should throw EntityNotFoundException if transaction is not found', async () => {
    const userId = 'user-123';
    const transactionId = 'non-existent';

    ledgerRepoMock.findTransactionById.mockResolvedValue(null);

    await expect(useCase.execute(userId, transactionId)).rejects.toThrow(EntityNotFoundException);
    expect(ledgerRepoMock.findTransactionById).toHaveBeenCalledWith(transactionId, userId);
    expect(ledgerRepoMock.deleteTransaction).not.toHaveBeenCalled();
  });
});
