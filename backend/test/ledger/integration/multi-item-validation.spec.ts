import { Test, TestingModule } from '@nestjs/testing';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { CreateTransactionUseCase } from '@/ledger/application/use-cases/create-transaction.use-case';
import { CreditCardReviewPort } from '@/ledger/application/ports/credit-card-review.port';
import { Account, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('Multi-Item Split Ledger Validation Tests', () => {
  let useCase: CreateTransactionUseCase;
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
              'saved-id',
              tx.userId,
              tx.accountingDate,
              tx.description,
              tx.entries,
              tx.createdAt,
              tx.originModule,
              tx.originEntityId,
            ),
        ),
      findTransactionById: jest.fn(),
      deleteTransaction: jest.fn(),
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

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreateTransactionUseCase,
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
            ensurePeriod: jest.fn().mockResolvedValue({ id: 'period-1', status: 'OPEN' }),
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

    useCase = module.get<CreateTransactionUseCase>(CreateTransactionUseCase);
  });

  it('should accept balanced multi-item split transactions (e.g. 1 Credit and 2 Debits)', async () => {
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Compra supermercado partida doble partida libre',
      entries: [
        { accountId: 'acc-credit-card', entryType: 'CREDIT' as const, amount: 100000 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 70000 },
        { accountId: 'acc-clothing', entryType: 'DEBIT' as const, amount: 30000 },
      ],
    };

    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id,
          id === 'acc-credit-card' ? 'LIABILITY' : 'EXPENSE',
          'cur-1',
          null,
          'ACTIVE',
        ),
    );

    const result = await useCase.execute(userId, dto);

    expect(result).toBeDefined();
    expect(result.id).toBe('saved-id');
    expect(result.entries).toHaveLength(3);
  });

  it('should reject unbalanced multi-item transactions', async () => {
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Descuadrado libre',
      entries: [
        { accountId: 'acc-credit-card', entryType: 'CREDIT' as const, amount: 100000 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 70000 },
        { accountId: 'acc-clothing', entryType: 'DEBIT' as const, amount: 28000 },
      ],
    };

    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id,
          id === 'acc-credit-card' ? 'LIABILITY' : 'EXPENSE',
          'cur-1',
          null,
          'ACTIVE',
        ),
    );

    await expect(useCase.execute(userId, dto)).rejects.toThrow(
      new DomainValidationException('Transaction is unbalanced by 2000'),
    );
  });
});
