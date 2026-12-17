import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthErrorCode, DangerZoneAction, FACTORY_RESET_PHRASE } from '@sistema-contable/shared';
import { InvalidCurrentPasswordException } from '../../domain/exceptions/auth.exception';
import { FactoryResetUseCase } from './factory-reset.use-case';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { BudgetEntity } from '../../infrastructure/database/entities/budget.entity';
import { LoanChargeColumnEntity } from '../../infrastructure/database/entities/loan-charge-column.entity';
import { LoanEntity } from '../../infrastructure/database/entities/loan.entity';
import { LoanInstallmentEntity } from '../../infrastructure/database/entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from '../../infrastructure/database/entities/loan-payment-allocation.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardTransactionCycleOverrideEntity } from '../../infrastructure/database/entities/credit-card-transaction-cycle-override.entity';
import { CreditCardPaymentPlanEntity } from '../../infrastructure/database/entities/credit-card-payment-plan.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { GoogleTokenVerifierPort } from '../auth/google-token-verifier.port';

describe('FactoryResetUseCase (US2)', () => {
  let useCase: FactoryResetUseCase;
  let userRepositoryMock: any;
  let entityManagerMock: any;
  let queryBuilderMock: any;
  let googleTokenVerifierMock: any;

  beforeEach(async () => {
    queryBuilderMock = {
      delete: jest.fn().mockReturnThis(),
      from: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      update: jest.fn().mockReturnThis(),
      set: jest.fn().mockReturnThis(),
      execute: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    entityManagerMock = {
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      find: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn().mockImplementation((entityClass, data) => data),
      save: jest.fn().mockImplementation((entityClass, data) => {
        if (Array.isArray(data)) {
          return Promise.resolve(data.map((d, i) => ({ id: `saved-id-${i}`, ...d })));
        }
        return Promise.resolve({ id: 'saved-id', ...data });
      }),
      createQueryBuilder: jest.fn().mockReturnValue(queryBuilderMock),
    };

    const dataSourceMock = {
      transaction: jest.fn().mockImplementation((isolationOrCb: any, maybeCb?: any) => {
        const cb = typeof isolationOrCb === 'function' ? isolationOrCb : maybeCb;
        return cb(entityManagerMock);
      }),
    };

    userRepositoryMock = {
      findOne: jest.fn(),
    };

    googleTokenVerifierMock = {
      verifyIdToken: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactoryResetUseCase,
        {
          provide: getRepositoryToken(UserEntity),
          useValue: userRepositoryMock,
        },
        {
          provide: DataSource,
          useValue: dataSourceMock,
        },
        {
          provide: UserCurrencyService,
          useValue: {
            getUserBaseCurrency: jest.fn().mockResolvedValue({
              id: 'curr-base-usd',
              isBase: true,
              code: 'USD',
            }),
          },
        },
        {
          provide: GoogleTokenVerifierPort,
          useValue: googleTokenVerifierMock,
        },
      ],
    }).compile();

    useCase = module.get<FactoryResetUseCase>(FactoryResetUseCase);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should throw UnauthorizedException if password does not match', async () => {
    const user: Partial<UserEntity> = {
      id: 'user-1',
      email: 'user@example.com',
      passwordHash: '$2b$10$hashedpassword',
    };

    jest.spyOn(bcrypt, 'compare').mockImplementation(() => Promise.resolve(false) as any);

    await expect(
      useCase.execute(user as UserEntity, {
        confirmationPhrase: FACTORY_RESET_PHRASE,
        currentPassword: 'wrongPassword',
      }),
    ).rejects.toThrow(InvalidCurrentPasswordException);
  });

  it('should throw NotFoundException if user id is passed and user is not in database', async () => {
    userRepositoryMock.findOne.mockResolvedValue(null);

    await expect(
      useCase.execute('non-existent-user', {
        confirmationPhrase: FACTORY_RESET_PHRASE,
        currentPassword: 'anyPassword',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('should atomically purge data and re-seed starter accounts upon valid password', async () => {
    const user: Partial<UserEntity> = {
      id: 'user-1',
      email: 'user@example.com',
      passwordHash: '$2b$10$hashedpassword',
    };

    jest.spyOn(bcrypt, 'compare').mockImplementation(() => Promise.resolve(true) as any);

    queryBuilderMock.getMany = jest.fn().mockResolvedValue([{ id: 'li-1' }]);
    entityManagerMock.find.mockImplementation((entityClass: any) => {
      if (entityClass === BudgetEntity) {
        return Promise.resolve([{ id: 'b-1' }]);
      }
      if (entityClass === LoanEntity) {
        return Promise.resolve([{ id: 'loan-1' }]);
      }
      if (entityClass === CreditCardEntity) {
        return Promise.resolve([{ id: 'cc-1' }]);
      }
      if (entityClass === AccountEntity) {
        return Promise.resolve([{ id: 'acc-1' }, { id: 'acc-2' }]);
      }
      if (entityClass === TransactionEntity) {
        return Promise.resolve([{ id: 'tx-1' }]);
      }
      return Promise.resolve([]);
    });

    entityManagerMock.findOne.mockImplementation((entityClass: any) => {
      if (entityClass === CurrencyEntity) {
        return Promise.resolve({ id: 'curr-base-usd', isBase: true, code: 'USD' });
      }
      return Promise.resolve(null);
    });

    const response = await useCase.execute(user as UserEntity, {
      confirmationPhrase: FACTORY_RESET_PHRASE,
      currentPassword: 'correctPassword',
    });

    expect(response.success).toBe(true);
    expect(response.action).toBe(DangerZoneAction.FACTORY_RESET);
    expect(response.message).toContain('restablecidos de fábrica');

    // Verify cascade deletions
    expect(entityManagerMock.createQueryBuilder).toHaveBeenCalled();
    expect(entityManagerMock.delete).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: 'user-1' }),
    );

    // Verify starter accounts, periods, and budgets re-seeded in batch
    // 1 (accounts batch) + 1 (periods batch) + 1 (budgets batch) = 3 save calls
    // Verify ordered Loans purge before Transactions & Accounts deletion
    const allDeletedTargets: Array<{ entity: unknown; order: number }> = [
      ...entityManagerMock.delete.mock.calls.map((c: unknown[], idx: number) => ({
        entity: c[0],
        order: entityManagerMock.delete.mock.invocationCallOrder[idx],
      })),
      ...queryBuilderMock.from.mock.calls.map((c: unknown[], idx: number) => ({
        entity: c[0],
        order: queryBuilderMock.from.mock.invocationCallOrder[idx],
      })),
    ];
    const firstOrderOf = (target: unknown) =>
      allDeletedTargets.find((entry) => entry.entity === target)?.order ?? -1;

    expect(firstOrderOf(LoanPaymentAllocationEntity)).toBeGreaterThan(-1);
    expect(firstOrderOf(LoanInstallmentEntity)).toBeGreaterThan(
      firstOrderOf(LoanPaymentAllocationEntity),
    );
    expect(firstOrderOf(LoanChargeColumnEntity)).toBeGreaterThan(
      firstOrderOf(LoanInstallmentEntity),
    );
    expect(firstOrderOf(LoanEntity)).toBeGreaterThan(firstOrderOf(LoanChargeColumnEntity));
    expect(firstOrderOf(CreditCardInstallmentEntity)).toBeGreaterThan(firstOrderOf(LoanEntity));
    expect(firstOrderOf(CreditCardInstallmentPlanEntity)).toBeGreaterThan(
      firstOrderOf(CreditCardInstallmentEntity),
    );
    expect(firstOrderOf(CreditCardPaymentPlanEntity)).toBeGreaterThan(
      firstOrderOf(CreditCardInstallmentPlanEntity),
    );
    expect(firstOrderOf(CreditCardTransactionCycleOverrideEntity)).toBeGreaterThan(
      firstOrderOf(CreditCardPaymentPlanEntity),
    );
    expect(firstOrderOf(CreditCardStatementEntity)).toBeGreaterThan(
      firstOrderOf(CreditCardTransactionCycleOverrideEntity),
    );
    expect(firstOrderOf(CreditCardEntity)).toBeGreaterThan(firstOrderOf(CreditCardStatementEntity));
    expect(firstOrderOf(TransactionEntity)).toBeGreaterThan(firstOrderOf(CreditCardEntity));
    expect(firstOrderOf(AccountEntity)).toBeGreaterThan(firstOrderOf(TransactionEntity));

    expect(entityManagerMock.save).toHaveBeenCalledTimes(3);
    expect(entityManagerMock.update).toHaveBeenCalledWith(
      UserEntity,
      { id: 'user-1' },
      { isOnboarded: false },
    );
  });

  it('allows Google-only passwordless user to factory reset with valid googleIdToken and resets isOnboarded', async () => {
    const googleUser: Partial<UserEntity> = {
      id: 'google-user-1',
      email: 'google@example.com',
      passwordHash: null,
      googleId: 'g-123',
      isOnboarded: true,
      baseCurrencyId: 'curr-base-usd',
    };

    googleTokenVerifierMock.verifyIdToken.mockResolvedValue({
      googleId: 'g-123',
      email: 'google@example.com',
      emailVerified: true,
      fullName: 'Google User',
      avatarUrl: null,
      iat: Math.floor(Date.now() / 1000),
    });
    entityManagerMock.find.mockResolvedValue([]);

    const response = await useCase.execute(googleUser as UserEntity, {
      confirmationPhrase: FACTORY_RESET_PHRASE,
      googleIdToken: 'fresh-google-token',
    });

    expect(response.success).toBe(true);
    expect(googleTokenVerifierMock.verifyIdToken).toHaveBeenCalledWith('fresh-google-token');
    expect(entityManagerMock.update).toHaveBeenCalledWith(
      UserEntity,
      { id: 'google-user-1' },
      { isOnboarded: false },
    );
  });

  it('rejects Google-only user factory reset when googleIdToken is missing or mismatched', async () => {
    const googleUser: Partial<UserEntity> = {
      id: 'google-user-1',
      email: 'google@example.com',
      passwordHash: null,
      googleId: 'g-123',
    };

    await expect(
      useCase.execute(googleUser as UserEntity, {
        confirmationPhrase: FACTORY_RESET_PHRASE,
      }),
    ).rejects.toThrow(UnauthorizedException);

    googleTokenVerifierMock.verifyIdToken.mockResolvedValue({
      googleId: 'g-different',
      email: 'other@example.com',
      emailVerified: true,
      fullName: 'Other User',
      avatarUrl: null,
    });

    await expect(
      useCase.execute(googleUser as UserEntity, {
        confirmationPhrase: FACTORY_RESET_PHRASE,
        googleIdToken: 'other-google-token',
      }),
    ).rejects.toMatchObject({
      response: { code: AuthErrorCode.GOOGLE_TOKEN_INVALID },
    });
  });

  it('rejects Google-only user factory reset when googleIdToken iat is stale (>300s)', async () => {
    const googleUser: Partial<UserEntity> = {
      id: 'google-user-1',
      email: 'google@example.com',
      passwordHash: null,
      googleId: 'g-123',
    };

    googleTokenVerifierMock.verifyIdToken.mockResolvedValue({
      googleId: 'g-123',
      email: 'google@example.com',
      emailVerified: true,
      fullName: 'Google User',
      avatarUrl: null,
      iat: Math.floor(Date.now() / 1000) - 301,
    });

    await expect(
      useCase.execute(googleUser as UserEntity, {
        confirmationPhrase: FACTORY_RESET_PHRASE,
        googleIdToken: 'stale-google-token',
      }),
    ).rejects.toMatchObject({
      status: 401,
      response: { code: AuthErrorCode.GOOGLE_TOKEN_INVALID },
    });
  });
});
