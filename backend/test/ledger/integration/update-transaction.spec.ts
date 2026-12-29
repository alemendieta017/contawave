import { Test, TestingModule } from '@nestjs/testing';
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

describe('Update Transaction Integration Tests', () => {
  let useCase: UpdateTransactionUseCase;
  let ledgerRepoMock: jest.Mocked<LedgerRepository>;

  beforeEach(async () => {
    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    ledgerRepoMock = {
      saveTransaction: jest.fn(),
      findTransactionById: jest.fn(),
      deleteTransaction: jest.fn(),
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
              newAccountingDate || '2026-06-02',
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
          provide: BalanceUpdateService,
          useValue: {
            updateBalances: jest.fn().mockResolvedValue(undefined),
          },
        },
        {
          provide: EnsurePeriodService,
          useValue: {
            ensurePeriod: jest.fn().mockResolvedValue({
              id: 'period-1',
              name: '2026-06',
              startDate: '2026-06-01',
              endDate: '2026-06-30',
              status: 'OPEN',
            }),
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

    useCase = module.get<UpdateTransactionUseCase>(UpdateTransactionUseCase);
  });

  it('should successfully update transaction dates, description, and journal entries', async () => {
    const userId = 'user-123';
    const transactionId = 'tx-123';

    const originalTx = new Transaction(transactionId, userId, '2026-06-01', 'Old Description', [
      new JournalEntry('e-1', 'acc-cash', 'CREDIT', 100, 100, 1),
      new JournalEntry('e-2', 'acc-food', 'DEBIT', 100, 100, 1),
    ]);

    const dto = {
      accountingDate: '2026-06-02',
      description: 'New Description',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 200 },
        { accountId: 'acc-rent', entryType: 'DEBIT' as const, amount: 200 },
      ],
    };

    ledgerRepoMock.findTransactionById.mockResolvedValue(originalTx);
    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id === 'acc-cash' ? 'Cash Account' : 'Rent Account',
          id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
          'USD',
          null,
          'ACTIVE',
        ),
    );

    const result = await useCase.execute(userId, transactionId, dto);

    expect(result).toBeDefined();
    expect(result.id).toBe(transactionId);
    expect(result.description).toBe('New Description');
    expect(result.accountingDate).toBe(dto.accountingDate);
    expect(result.entries).toHaveLength(2);
    expect(ledgerRepoMock.rebuildTransactionEntries).toHaveBeenCalledWith(
      userId,
      transactionId,
      expect.any(Array),
      'New Description',
      '2026-06-02',
    );
  });

  it('should throw EntityNotFoundException if transaction is not found', async () => {
    ledgerRepoMock.findTransactionById.mockResolvedValue(null);

    const dto = {
      accountingDate: '2026-06-02',
      description: 'New Description',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 200 },
        { accountId: 'acc-rent', entryType: 'DEBIT' as const, amount: 200 },
      ],
    };

    await expect(useCase.execute('user-123', 'non-existent', dto)).rejects.toThrow(
      EntityNotFoundException,
    );
  });

  it('should throw DomainValidationException if updated entries are unbalanced', async () => {
    const userId = 'user-123';
    const transactionId = 'tx-123';

    const originalTx = new Transaction(transactionId, userId, '2026-06-01', 'Old Description', []);

    const dto = {
      accountingDate: '2026-06-02',
      description: 'New Description',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 200 },
        { accountId: 'acc-rent', entryType: 'DEBIT' as const, amount: 150 },
      ],
    };

    ledgerRepoMock.findTransactionById.mockResolvedValue(originalTx);
    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id === 'acc-cash' ? 'Cash Account' : 'Rent Account',
          id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
          'USD',
          null,
          'ACTIVE',
        ),
    );

    await expect(useCase.execute(userId, transactionId, dto)).rejects.toThrow(
      DomainValidationException,
    );
  });

  it('should throw DomainValidationException if updated entry account is inactive', async () => {
    const userId = 'user-123';
    const transactionId = 'tx-123';

    const originalTx = new Transaction(transactionId, userId, '2026-06-01', 'Old Description', []);

    const dto = {
      accountingDate: '2026-06-02',
      description: 'New Description',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 200 },
        { accountId: 'acc-rent', entryType: 'DEBIT' as const, amount: 200 },
      ],
    };

    ledgerRepoMock.findTransactionById.mockResolvedValue(originalTx);
    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id === 'acc-cash' ? 'Cash Account' : 'Rent Account',
          id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
          'USD',
          null,
          id === 'acc-rent' ? 'INACTIVE' : 'ACTIVE',
        ),
    );

    await expect(useCase.execute(userId, transactionId, dto)).rejects.toThrow(
      DomainValidationException,
    );
  });

  it('should throw EntityNotFoundException if account does not exist or is not owned by the user', async () => {
    const userId = 'user-123';
    const transactionId = 'tx-123';

    const originalTx = new Transaction(transactionId, userId, '2026-06-01', 'Old Description', []);

    const dto = {
      accountingDate: '2026-06-02',
      description: 'New Description',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 200 },
        { accountId: 'acc-rent', entryType: 'DEBIT' as const, amount: 200 },
      ],
    };

    ledgerRepoMock.findTransactionById.mockResolvedValue(originalTx);
    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id: string) => {
      if (id === 'acc-rent') {
        return null;
      }
      return new Account(id, userId, 'Cash Account', 'ASSET', 'USD', null, 'ACTIVE');
    });

    await expect(useCase.execute(userId, transactionId, dto)).rejects.toThrow(
      EntityNotFoundException,
    );
  });

  it('should auto-provision new period when updating transaction date to a future month', async () => {
    const userId = 'user-123';
    const transactionId = 'tx-123';

    const originalTx = new Transaction(transactionId, userId, '2026-06-01', 'Old Description', [
      new JournalEntry('e-1', 'acc-cash', 'CREDIT', 100, 100, 1),
      new JournalEntry('e-2', 'acc-food', 'DEBIT', 100, 100, 1),
    ]);

    const dto = {
      accountingDate: '2027-04-15',
      description: 'Future Expense',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 150 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 150 },
      ],
    };

    ledgerRepoMock.findTransactionById.mockResolvedValue(originalTx);
    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(id, userId, 'Account', id === 'acc-cash' ? 'ASSET' : 'EXPENSE', 'USD'),
    );

    const result = await useCase.execute(userId, transactionId, dto);
    expect(result.accountingDate).toBe('2027-04-15');
    expect(result.description).toBe('Future Expense');
  });
});
