import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import request from 'supertest';
import { AdjustAccountBalanceUseCase } from '@/accounts/application/use-cases/adjust-account-balance.use-case';
import { CreateAccountUseCase } from '@/accounts/application/use-cases/create-account.use-case';
import { DeleteAccountUseCase } from '@/accounts/application/use-cases/delete-account.use-case';
import { GetAccountsSummaryUseCase } from '@/accounts/application/use-cases/get-accounts-summary.use-case';
import { AccountsSummaryQueryPort } from '@/accounts/application/ports/accounts-summary-query.port';
import { UpdateAccountUseCase } from '@/accounts/application/use-cases/update-account.use-case';
import { AccountController } from '@/accounts/infrastructure/http/account.controller';
import { JwtAuthGuard } from '@/auth/infrastructure/http/guards/jwt-auth.guard';
import { CreateTransactionUseCase } from '@/ledger/application/use-cases/create-transaction.use-case';
import { DeleteTransactionUseCase } from '@/ledger/application/use-cases/delete-transaction.use-case';
import { LedgerQueryPort } from '@/ledger/application/ports/ledger-query.port';
import { UpdateTransactionUseCase } from '@/ledger/application/use-cases/update-transaction.use-case';
import { LedgerController } from '@/ledger/infrastructure/http/ledger.controller';
import { DomainExceptionFilter } from '@/shared/infrastructure/http/filters/domain-exception.filter';

describe('Ledger Endpoints Contract Tests', () => {
  let app: INestApplication;

  const mockLedgerQueryPort = {
    listTransactions: jest.fn().mockResolvedValue([]),
    getTransactionById: jest
      .fn()
      .mockResolvedValue({ id: 'tx-123', description: 'Test transaction', entries: [] }),
  };

  const mockAccountsSummaryQueryPort = {
    listAccountsWithDetails: jest.fn().mockResolvedValue([{ id: 'acc-1', name: 'Test Account' }]),
    getSummaryCalculationInputs: jest.fn(),
    getAccountEntrySums: jest.fn(),
    createBalanceTransaction: jest.fn(),
  };

  const mockCreateTransactionUseCase = {
    execute: jest.fn().mockResolvedValue({ id: 'tx-new', description: 'Created' }),
  };

  const mockUpdateTransactionUseCase = {
    execute: jest.fn().mockResolvedValue({ id: 'tx-123', description: 'Updated' }),
  };

  const mockDeleteTransactionUseCase = {
    execute: jest.fn().mockResolvedValue(undefined),
  };

  const mockCreateAccountUseCase = {
    execute: jest.fn().mockResolvedValue({ id: 'acc-new', name: 'Created Account' }),
  };

  const mockGetAccountsSummaryUseCase = {
    execute: jest.fn().mockResolvedValue({ totalBalance: 1000 }),
  };

  const mockDeleteAccountUseCase = {
    execute: jest.fn().mockResolvedValue({ success: true, action: 'DELETED' }),
  };

  const mockUpdateAccountUseCase = {
    execute: jest.fn().mockResolvedValue({ success: true }),
  };

  const mockAdjustAccountBalanceUseCase = {
    execute: jest
      .fn()
      .mockResolvedValue({ success: true, message: 'Saldo ajustado exitosamente.' }),
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [LedgerController, AccountController],
      providers: [
        {
          provide: CreateTransactionUseCase,
          useValue: mockCreateTransactionUseCase,
        },
        {
          provide: UpdateTransactionUseCase,
          useValue: mockUpdateTransactionUseCase,
        },
        {
          provide: DeleteTransactionUseCase,
          useValue: mockDeleteTransactionUseCase,
        },
        {
          provide: LedgerQueryPort,
          useValue: mockLedgerQueryPort,
        },
        {
          provide: AccountsSummaryQueryPort,
          useValue: mockAccountsSummaryQueryPort,
        },
        {
          provide: CreateAccountUseCase,
          useValue: mockCreateAccountUseCase,
        },
        {
          provide: GetAccountsSummaryUseCase,
          useValue: mockGetAccountsSummaryUseCase,
        },
        {
          provide: DeleteAccountUseCase,
          useValue: mockDeleteAccountUseCase,
        },
        {
          provide: UpdateAccountUseCase,
          useValue: mockUpdateAccountUseCase,
        },
        {
          provide: AdjustAccountBalanceUseCase,
          useValue: mockAdjustAccountBalanceUseCase,
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalFilters(new DomainExceptionFilter());
    app.useGlobalPipes(new ValidationPipe({ transform: true }));

    // Inject mock user to req.user for @CurrentUser() decorator
    app.use((req: any, _res: any, next: any) => {
      req.user = { id: 'user-uuid', email: 'user@example.com' };
      next();
    });

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('POST /api/transactions', () => {
    it('should return 400 Bad Request if entries schema is invalid (empty or malformed)', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/transactions')
        .send({
          accountingDate: 'invalid-date',
          description: '',
          entries: [],
        })
        .expect(400);
      expect(res.status).toBe(400);
    });

    it('should create balanced transactions successfully', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/transactions')
        .send({
          accountingDate: '2026-07-03',
          description: 'Valid transaction',
          entries: [
            { accountId: 'acc-1', entryType: 'DEBIT', amount: 100 },
            { accountId: 'acc-2', entryType: 'CREDIT', amount: 100 },
          ],
        })
        .expect(201);
      expect(res.status).toBe(201);
    });
  });

  describe('POST /api/accounts', () => {
    it('should validate account creation payload contract', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/accounts')
        .send({
          name: '',
          type: 'INVALID_TYPE',
        })
        .expect(400);
      expect(res.status).toBe(400);
    });
  });

  describe('GET /api/accounts/summary', () => {
    it('should return the accounts summary for the user', async () => {
      const res = await request(app.getHttpServer()).get('/api/accounts/summary').expect(200);
      expect(res.status).toBe(200);
    });
  });

  describe('DELETE /api/accounts/:id', () => {
    it('should call delete account usecase and return 200', async () => {
      await request(app.getHttpServer()).delete('/api/accounts/acc-123').expect(200);
      expect(mockDeleteAccountUseCase.execute).toHaveBeenCalledWith('user-uuid', 'acc-123');
    });
  });
});
