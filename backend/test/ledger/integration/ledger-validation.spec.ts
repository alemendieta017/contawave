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

describe('Ledger Validation Integration Tests (Double-Entry)', () => {
  let useCase: CreateTransactionUseCase;
  let ledgerRepoMock: jest.Mocked<LedgerRepository>;
  let mockEnsurePeriodService: { ensurePeriod: jest.Mock };
  let txManagerMock: { runInTransaction: jest.Mock };

  beforeEach(async () => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    mockEnsurePeriodService = {
      ensurePeriod: jest.fn().mockImplementation((userId: string, periodStr: string) => {
        return Promise.resolve({
          id: `period-${periodStr}`,
          name: periodStr,
          startDate: `${periodStr}-01`,
          endDate: `${periodStr}-28`,
          status: 'OPEN',
          userId,
        });
      }),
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
          useValue: mockEnsurePeriodService,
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

  it('should save a balanced transaction successfully (Sum of Debits === Sum of Credits)', async () => {
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Compra supermercado',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50000 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 50000 },
      ],
    };

    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id === 'acc-cash' ? 'Efectivo' : 'Comida',
          id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
          'cur-1',
          null,
          'ACTIVE',
        ),
    );

    const result = await useCase.execute(userId, dto);

    expect(result).toBeDefined();
    expect(result.id).toBe('saved-id');
    expect(result.entries).toHaveLength(2);
    expect(txManagerMock.runInTransaction).toHaveBeenCalled();
  });

  it('should throw DomainValidationException if debits and credits do not balance (FR-002)', async () => {
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Asiento descuadrado',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50000 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 48000 },
      ],
    };

    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id === 'acc-cash' ? 'Efectivo' : 'Comida',
          id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
          'cur-1',
          null,
          'ACTIVE',
        ),
    );

    await expect(useCase.execute(userId, dto)).rejects.toThrow(
      new DomainValidationException('Transaction is unbalanced by 2000'),
    );
  });

  it('should throw DomainValidationException when creating a journal entry targeting NET_INCOME system account (US4)', async () => {
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Asiento manual a resultado del ejercicio',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50000 },
        { accountId: 'acc-net-income', entryType: 'DEBIT' as const, amount: 50000 },
      ],
    };

    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id === 'acc-cash' ? 'Efectivo' : 'Resultado del Ejercicio',
          id === 'acc-cash' ? 'ASSET' : 'EQUITY',
          'cur-1',
          null,
          'ACTIVE',
          null,
          id === 'acc-net-income' ? 'NET_INCOME' : null,
        ),
    );

    await expect(useCase.execute(userId, dto)).rejects.toThrow(
      new DomainValidationException(
        'System account NET_INCOME is non-operable for manual journal entries',
      ),
    );
  });

  it('should allow creating a journal entry targeting RETAINED_EARNINGS system account (US4)', async () => {
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Distribución de dividendos a resultados acumulados',
      entries: [
        { accountId: 'acc-retained-earnings', entryType: 'DEBIT' as const, amount: 50000 },
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50000 },
      ],
    };

    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id === 'acc-cash' ? 'Efectivo' : 'Resultados Acumulados',
          id === 'acc-cash' ? 'ASSET' : 'EQUITY',
          'cur-1',
          null,
          'ACTIVE',
          null,
          id === 'acc-retained-earnings' ? 'RETAINED_EARNINGS' : null,
        ),
    );

    const result = await useCase.execute(userId, dto);

    expect(result).toBeDefined();
    expect(result.id).toBe('saved-id');
  });

  it('should allow unconstrained ledger posting across arbitrary months without boundary errors (US1)', async () => {
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2028-11-20',
      description: 'Futura compra sin restricción de ejercicio fiscal',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 1500 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 1500 },
      ],
    };

    ledgerRepoMock.findAccountForUpdate.mockImplementation(
      async (id: string) =>
        new Account(
          id,
          userId,
          id === 'acc-cash' ? 'Efectivo' : 'Comida',
          id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
          'cur-1',
          null,
          'ACTIVE',
        ),
    );

    const result = await useCase.execute(userId, dto);
    expect(result).toBeDefined();
    expect(result.id).toBe('saved-id');
    expect(mockEnsurePeriodService.ensurePeriod).toHaveBeenCalledWith(userId, '2028-11');
  });
});
