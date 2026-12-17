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

describe('Ledger Validation Integration Tests (Double-Entry)', () => {
  let useCase: CreateTransactionUseCase;
  let mockEntityManager: any;
  let mockEnsurePeriodService: any;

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
    mockEnsurePeriodService = {
      ensurePeriod: jest.fn().mockImplementation((em, userId, periodStr) => {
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

    mockEntityManager = {
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((cls, obj) => ({ id: 'mock-id', ...obj })),
      save: jest
        .fn()
        .mockImplementation((cls, entity) => Promise.resolve({ ...entity, id: 'saved-id' })),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CreateTransactionUseCase,
        {
          provide: EnsurePeriodService,
          useValue: mockEnsurePeriodService,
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

  it('should save a balanced transaction successfully (Sum of Debits === Sum of Credits)', async () => {
    // Arrange
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Compra supermercado',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50000 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 50000 },
      ],
    };

    mockEntityManager.findOne.mockImplementation((cls, options) => {
      const id = options.where.id;
      return Promise.resolve({
        id,
        userId,
        name: id === 'acc-cash' ? 'Efectivo' : 'Comida',
        type: id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
        status: 'ACTIVE',
        currency: { rateToBase: 1.0 },
      });
    });

    // Act
    const result = await useCase.execute(userId, dto);

    // Assert
    expect(result).toBeDefined();
    expect(result.id).toBe('saved-id');
    expect(result.entries).toHaveLength(2);
    expect(mockDataSource.transaction).toHaveBeenCalled();
  });

  it('should throw BadRequestException if debits and credits do not balance (FR-002)', async () => {
    // Arrange
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Asiento descuadrado',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50000 },
        { accountId: 'acc-food', entryType: 'DEBIT' as const, amount: 48000 }, // Descuadrado por 2000
      ],
    };

    mockEntityManager.findOne.mockImplementation((cls, options) => {
      const id = options.where.id;
      return Promise.resolve({
        id,
        userId,
        name: id === 'acc-cash' ? 'Efectivo' : 'Comida',
        type: id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
        status: 'ACTIVE',
        currency: { rateToBase: 1.0 },
      });
    });

    // Act & Assert
    await expect(useCase.execute(userId, dto)).rejects.toThrow(
      new BadRequestException('Transaction is unbalanced by 2000'),
    );
  });

  it('should throw BadRequestException when creating a journal entry targeting NET_INCOME system account (US4)', async () => {
    // Arrange
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Asiento manual a resultado del ejercicio',
      entries: [
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50000 },
        { accountId: 'acc-net-income', entryType: 'DEBIT' as const, amount: 50000 },
      ],
    };

    mockEntityManager.findOne.mockImplementation((cls, options) => {
      const id = options.where.id;
      return Promise.resolve({
        id,
        userId,
        name: id === 'acc-cash' ? 'Efectivo' : 'Resultado del Ejercicio',
        type: id === 'acc-cash' ? 'ASSET' : 'EQUITY',
        status: 'ACTIVE',
        systemRole: id === 'acc-net-income' ? 'NET_INCOME' : null,
        currency: { rateToBase: 1.0 },
      });
    });

    // Act & Assert
    await expect(useCase.execute(userId, dto)).rejects.toThrow(
      new BadRequestException(
        'System account NET_INCOME is non-operable for manual journal entries',
      ),
    );
  });

  it('should allow creating a journal entry targeting RETAINED_EARNINGS system account (US4)', async () => {
    // Arrange
    const userId = 'user-uuid';
    const dto = {
      accountingDate: '2026-07-03',
      description: 'Distribución de dividendos a resultados acumulados',
      entries: [
        { accountId: 'acc-retained-earnings', entryType: 'DEBIT' as const, amount: 50000 },
        { accountId: 'acc-cash', entryType: 'CREDIT' as const, amount: 50000 },
      ],
    };

    mockEntityManager.findOne.mockImplementation((cls, options) => {
      const id = options.where.id;
      return Promise.resolve({
        id,
        userId,
        name: id === 'acc-cash' ? 'Efectivo' : 'Resultados Acumulados',
        type: id === 'acc-cash' ? 'ASSET' : 'EQUITY',
        status: 'ACTIVE',
        systemRole: id === 'acc-retained-earnings' ? 'RETAINED_EARNINGS' : null,
        currency: { rateToBase: 1.0 },
      });
    });

    // Act
    const result = await useCase.execute(userId, dto);

    // Assert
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

    mockEntityManager.findOne.mockImplementation((cls, options) => {
      const id = options.where.id;
      return Promise.resolve({
        id,
        userId,
        name: id === 'acc-cash' ? 'Efectivo' : 'Comida',
        type: id === 'acc-cash' ? 'ASSET' : 'EXPENSE',
        status: 'ACTIVE',
        currency: { rateToBase: 1.0 },
      });
    });

    const result = await useCase.execute(userId, dto);
    expect(result).toBeDefined();
    expect(result.id).toBe('saved-id');
    expect(mockEnsurePeriodService.ensurePeriod).toHaveBeenCalledWith(
      mockEntityManager,
      userId,
      '2028-11',
    );
  });
});
