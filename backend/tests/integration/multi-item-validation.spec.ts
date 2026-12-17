import { Test, TestingModule } from '@nestjs/testing';
import { CreateTransactionUseCase } from '../../src/application/ledger/create-transaction.use-case';
import { getRepositoryToken } from '@nestjs/typeorm';
import { TransactionEntity } from '../../src/infrastructure/database/entities/transaction.entity';
import { JournalEntryEntity } from '../../src/infrastructure/database/entities/journal-entry.entity';
import { AccountEntity } from '../../src/infrastructure/database/entities/account.entity';
import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { BalanceUpdateService } from '../../src/application/periods/balance-update.service';
import { EnsurePeriodService } from '../../src/application/periods/ensure-period.service';
import { UserCurrencyService } from '../../src/application/currencies/user-currency.service';

describe('Multi-Item Split Ledger Validation Tests', () => {
  let useCase: CreateTransactionUseCase;
  let mockEntityManager: any;

  const mockTransactionRepo = {};
  const mockAccountRepo = {};
  const mockJournalEntryRepo = {};

  const mockDataSource = {
    transaction: jest.fn().mockImplementation(async (isolation, cb) => {
      const callback = typeof isolation === 'function' ? isolation : cb;
      return callback(mockEntityManager);
    }),
  };

  beforeEach(async () => {
    mockEntityManager = {
      save: jest
        .fn()
        .mockImplementation((cls, entity) =>
          Promise.resolve({ ...(entity || cls), id: 'saved-id' }),
        ),
      create: jest.fn().mockImplementation((entityClass, data) => data),
      findOne: jest.fn(),
      createQueryBuilder: jest.fn().mockReturnValue({
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getOne: jest.fn().mockResolvedValue({ id: 'period-1', status: 'OPEN' }),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreateTransactionUseCase,
        {
          provide: EnsurePeriodService,
          useValue: {
            ensurePeriod: jest.fn().mockResolvedValue({ id: 'period-1', status: 'OPEN' }),
          },
        },
        {
          provide: getRepositoryToken(TransactionEntity),
          useValue: mockTransactionRepo,
        },
        {
          provide: getRepositoryToken(AccountEntity),
          useValue: mockAccountRepo,
        },
        {
          provide: getRepositoryToken(JournalEntryEntity),
          useValue: mockJournalEntryRepo,
        },
        {
          provide: DataSource,
          useValue: mockDataSource,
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
    // Arrange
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

    mockEntityManager.findOne.mockImplementation((cls, options) => {
      const id = options.where.id;
      return Promise.resolve({
        id,
        userId,
        name: id,
        type: id === 'acc-credit-card' ? 'LIABILITY' : 'EXPENSE',
        status: 'ACTIVE',
        currency: { rateToBase: 1.0 },
      });
    });

    // Act
    const result = await useCase.execute(userId, dto);

    // Assert
    expect(result).toBeDefined();
    expect(result.id).toBe('saved-id');
    expect(result.entries).toHaveLength(3);
  });

  it('should reject unbalanced multi-item transactions', async () => {
    // Arrange
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Descuadrado libre',
      entries: [
        { accountId: 'acc-credit-card', entryType: 'CREDIT' as const, amount: 100000 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 70000 },
        { accountId: 'acc-clothing', entryType: 'DEBIT' as const, amount: 28000 }, // unbalanced by 2000
      ],
    };

    mockEntityManager.findOne.mockImplementation((cls, options) => {
      const id = options.where.id;
      return Promise.resolve({
        id,
        userId,
        name: id,
        type: id === 'acc-credit-card' ? 'LIABILITY' : 'EXPENSE',
        status: 'ACTIVE',
        currency: { rateToBase: 1.0 },
      });
    });

    // Act & Assert
    await expect(useCase.execute(userId, dto)).rejects.toThrow(
      new BadRequestException('Transaction is unbalanced by 2000'),
    );
  });
});
