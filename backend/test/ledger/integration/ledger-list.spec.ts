import { Test, TestingModule } from '@nestjs/testing';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { CreateTransactionUseCase } from '@/ledger/application/use-cases/create-transaction.use-case';
import { DeleteTransactionUseCase } from '@/ledger/application/use-cases/delete-transaction.use-case';
import { LedgerQueryPort } from '@/ledger/application/ports/ledger-query.port';
import { UpdateTransactionUseCase } from '@/ledger/application/use-cases/update-transaction.use-case';
import { LedgerController } from '@/ledger/infrastructure/http/ledger.controller';
import { TypeOrmLedgerQuery } from '@/ledger/infrastructure/persistence/queries/typeorm-ledger.query';
import { TypeOrmTransactionManager } from '@/shared/infrastructure/database/typeorm-transaction-manager';

describe('LedgerController List Timezone Handling (pure date strings)', () => {
  let controller: LedgerController;
  let mockQueryBuilder: any;

  beforeEach(async () => {
    mockQueryBuilder = {
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      addOrderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockResolvedValue([]),
    };

    const mockTxManager = {
      getManager: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(mockQueryBuilder),
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [LedgerController],
      providers: [
        TypeOrmLedgerQuery,
        {
          provide: LedgerQueryPort,
          useExisting: TypeOrmLedgerQuery,
        },
        {
          provide: TypeOrmTransactionManager,
          useValue: mockTxManager,
        },
        {
          provide: CreateTransactionUseCase,
          useValue: {},
        },
        {
          provide: UpdateTransactionUseCase,
          useValue: {},
        },
        {
          provide: DeleteTransactionUseCase,
          useValue: {},
        },
        {
          provide: UserCurrencyService,
          useValue: {
            getCurrenciesForUser: jest.fn().mockResolvedValue([]),
          },
        },
      ],
    }).compile();

    controller = module.get<LedgerController>(LedgerController);
  });

  it('should accept YYYY-MM-DD strings and query accountingDate directly', async () => {
    const user = { id: 'user-uuid', email: 'user@example.com' } as any;
    const startDate = '2026-06-01';
    const endDate = '2026-06-30';

    await controller.list(user, startDate, endDate);

    // Verify andWhere calls
    const startCall = mockQueryBuilder.andWhere.mock.calls.find((call: any) =>
      call[0].includes('tx.accountingDate >='),
    );
    const endCall = mockQueryBuilder.andWhere.mock.calls.find((call: any) =>
      call[0].includes('tx.accountingDate <='),
    );

    expect(startCall).toBeDefined();
    expect(endCall).toBeDefined();

    expect(startCall[1].startDate).toBe('2026-06-01');
    expect(endCall[1].endDate).toBe('2026-06-30');
  });

  it('should order transactions by accountingDate DESC, createdAt DESC, and id DESC', async () => {
    const user = { id: 'user-uuid', email: 'user@example.com' } as any;

    await controller.list(user);

    expect(mockQueryBuilder.orderBy).toHaveBeenCalledWith('tx.accountingDate', 'DESC');
    expect(mockQueryBuilder.addOrderBy).toHaveBeenCalledWith('tx.createdAt', 'DESC');
    expect(mockQueryBuilder.addOrderBy).toHaveBeenCalledWith('tx.id', 'DESC');
  });
});
