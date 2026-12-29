import { Test, TestingModule } from '@nestjs/testing';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { CreateTransactionUseCase } from '@/ledger/application/use-cases/create-transaction.use-case';
import { DeleteTransactionUseCase } from '@/ledger/application/use-cases/delete-transaction.use-case';
import { CreditCardReviewPort } from '@/ledger/application/ports/credit-card-review.port';
import { UpdateTransactionUseCase } from '@/ledger/application/use-cases/update-transaction.use-case';
import { Account, JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('Continuous Periods Non-Blocking Integration Tests (SCO-42)', () => {
  let createUseCase: CreateTransactionUseCase;
  let deleteUseCase: DeleteTransactionUseCase;
  let updateUseCase: UpdateTransactionUseCase;
  let ledgerRepoMock: jest.Mocked<LedgerRepository>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    ledgerRepoMock = {
      saveTransaction: jest
        .fn()
        .mockImplementation(
          async (tx: Transaction) =>
            new Transaction(
              tx.id || 'mock-saved-id',
              tx.userId,
              tx.accountingDate,
              tx.description,
              tx.entries,
            ),
        ),
      findTransactionById: jest.fn(),
      deleteTransaction: jest.fn().mockResolvedValue(undefined),
      rebuildTransactionEntries: jest
        .fn()
        .mockImplementation(
          async (
            userId: string,
            transactionId: string,
            entries: JournalEntry[],
            newDescription?: string,
            newAccountingDate?: string,
          ) =>
            new Transaction(
              transactionId,
              userId,
              newAccountingDate || '2026-04-15',
              newDescription || '',
              entries,
            ),
        ),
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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreateTransactionUseCase,
        DeleteTransactionUseCase,
        UpdateTransactionUseCase,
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
          provide: EnsurePeriodService,
          useValue: {
            ensurePeriod: jest.fn().mockResolvedValue({ id: 'period-1', name: '2026-03' }),
          },
        },
        {
          provide: BalanceUpdateService,
          useValue: {
            updateBalances: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: UserCurrencyService,
          useValue: {
            getRateMapForUser: jest.fn().mockResolvedValue(new Map()),
          },
        },
      ],
    }).compile();

    createUseCase = module.get<CreateTransactionUseCase>(CreateTransactionUseCase);
    deleteUseCase = module.get<DeleteTransactionUseCase>(DeleteTransactionUseCase);
    updateUseCase = module.get<UpdateTransactionUseCase>(UpdateTransactionUseCase);
  });

  it('should seamlessly create a transaction in any historical or future continuous period', async () => {
    const userId = 'user-1';
    const dto = {
      accountingDate: '2026-03-15',
      description: 'Buying supplies',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50 },
        { accountId: 'acc-supplies', entryType: 'DEBIT' as const, amount: 50 },
      ],
    };

    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id: string) => {
      if (id === 'acc-cash') {
        return new Account('acc-cash', userId, 'Cash', 'ASSET', 'curr-1', null, 'ACTIVE');
      }
      if (id === 'acc-supplies') {
        return new Account('acc-supplies', userId, 'Supplies', 'EXPENSE', 'curr-1', null, 'ACTIVE');
      }
      return null;
    });

    const result = await createUseCase.execute(userId, dto);
    expect(result).toBeDefined();
    expect(result.description).toBe('Buying supplies');
  });

  it('should seamlessly delete a transaction in continuous periods', async () => {
    const userId = 'user-1';
    const txId = 'tx-1';

    ledgerRepoMock.findTransactionById.mockResolvedValue(
      new Transaction(txId, userId, '2026-03-15', 'Buying supplies', []),
    );

    const result = await deleteUseCase.execute(userId, txId);
    expect(result).toEqual({ success: true, id: txId });
  });

  it('should seamlessly update a transaction across continuous periods', async () => {
    const userId = 'user-1';
    const txId = 'tx-1';
    const dto = {
      accountingDate: '2026-04-15',
      description: 'Updated supplies',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 60 },
        { accountId: 'acc-supplies', entryType: 'DEBIT' as const, amount: 60 },
      ],
    };

    ledgerRepoMock.findTransactionById.mockResolvedValue(
      new Transaction(txId, userId, '2026-03-15', 'Buying supplies', []),
    );
    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id: string) => {
      if (id === 'acc-cash') {
        return new Account('acc-cash', userId, 'Cash', 'ASSET', 'curr-1', null, 'ACTIVE');
      }
      if (id === 'acc-supplies') {
        return new Account('acc-supplies', userId, 'Supplies', 'EXPENSE', 'curr-1', null, 'ACTIVE');
      }
      return null;
    });

    const result = await updateUseCase.execute(userId, txId, dto);
    expect(result).toBeDefined();
    expect(result.description).toBe('Updated supplies');
  });
});
