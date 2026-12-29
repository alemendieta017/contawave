import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { AuthErrorCode, DangerZoneAction, FACTORY_RESET_PHRASE } from '@sistema-contable/shared';
import { GoogleTokenVerifierPort } from '@/auth/application/ports/google-token-verifier.port';
import { InvalidCurrentPasswordException } from '@/auth/domain/exceptions/auth.exception';
import { UserRepository } from '@/auth/domain/repositories/user.repository';
import { User } from '@/auth/domain/models/user.model';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { PeriodBalanceQueryPort } from '@/periods/application/ports/period-balance-query.port';
import { Period } from '@/periods/domain/models/period.model';
import { PeriodRepository } from '@/periods/domain/repositories/period.repository';
import { FactoryResetUseCase } from '@/settings/application/use-cases/factory-reset.use-case';
import { WorkspacePurgePort } from '@/settings/application/ports/workspace-purge.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainUnauthorizedException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('FactoryResetUseCase (US2)', () => {
  let useCase: FactoryResetUseCase;
  let userRepositoryMock: jest.Mocked<
    Pick<UserRepository, 'findById' | 'provisionStarterAccounts'>
  >;
  let workspacePurgeMock: jest.Mocked<WorkspacePurgePort>;
  let periodRepositoryMock: jest.Mocked<
    Pick<PeriodRepository, 'findAllByUserOrdered' | 'saveMany'>
  >;
  let periodBalanceQueryMock: jest.Mocked<Pick<PeriodBalanceQueryPort, 'ensureDefaultBudgets'>>;
  let googleTokenVerifierMock: jest.Mocked<GoogleTokenVerifierPort>;
  let txManagerMock: TransactionManager;

  beforeEach(async () => {
    txManagerMock = {
      runInTransaction: jest.fn(async <T>(work: () => Promise<T>): Promise<T> => work()),
    };

    userRepositoryMock = {
      findById: jest.fn(),
      provisionStarterAccounts: jest.fn().mockResolvedValue(undefined),
    };

    workspacePurgeMock = {
      purgeUserAccountingData: jest.fn().mockResolvedValue(undefined),
      purgeUserAndTokens: jest.fn().mockResolvedValue(undefined),
      resetUserOnboarding: jest.fn().mockResolvedValue(undefined),
    };

    periodRepositoryMock = {
      findAllByUserOrdered: jest.fn().mockResolvedValue([]),
      saveMany: jest
        .fn()
        .mockImplementation(async (periods: Period[]) =>
          periods.map(
            (p, idx) =>
              new Period(`period-${idx + 1}`, p.userId, p.name, p.startDate, p.endDate, p.status),
          ),
        ),
    };

    periodBalanceQueryMock = {
      ensureDefaultBudgets: jest.fn().mockResolvedValue(undefined),
    };

    googleTokenVerifierMock = {
      verifyIdToken: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FactoryResetUseCase,
        {
          provide: TransactionManager,
          useValue: txManagerMock,
        },
        {
          provide: UserRepository,
          useValue: userRepositoryMock,
        },
        {
          provide: WorkspacePurgePort,
          useValue: workspacePurgeMock,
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
          provide: PeriodRepository,
          useValue: periodRepositoryMock,
        },
        {
          provide: PeriodBalanceQueryPort,
          useValue: periodBalanceQueryMock,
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

  it('should throw InvalidCurrentPasswordException if password does not match', async () => {
    const user: Partial<User> = {
      id: 'user-1',
      email: 'user@example.com',
      passwordHash: '$2b$10$hashedpassword',
    };

    jest.spyOn(bcrypt, 'compare').mockImplementation(() => Promise.resolve(false) as any);

    await expect(
      useCase.execute(user as User, {
        confirmationPhrase: FACTORY_RESET_PHRASE,
        currentPassword: 'wrongPassword',
      }),
    ).rejects.toThrow(InvalidCurrentPasswordException);
  });

  it('should throw EntityNotFoundException if user id is passed and user is not in database', async () => {
    userRepositoryMock.findById.mockResolvedValue(null);

    await expect(
      useCase.execute('non-existent-user', {
        confirmationPhrase: FACTORY_RESET_PHRASE,
        currentPassword: 'anyPassword',
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('should atomically purge data and re-seed starter accounts upon valid password', async () => {
    const user: Partial<User> = {
      id: 'user-1',
      email: 'user@example.com',
      passwordHash: '$2b$10$hashedpassword',
    };

    jest.spyOn(bcrypt, 'compare').mockImplementation(() => Promise.resolve(true) as any);

    const response = await useCase.execute(user as User, {
      confirmationPhrase: FACTORY_RESET_PHRASE,
      currentPassword: 'correctPassword',
    });

    expect(response.success).toBe(true);
    expect(response.action).toBe(DangerZoneAction.FACTORY_RESET);
    expect(response.message).toContain('restablecidos de fábrica');

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'SERIALIZABLE',
    });
    expect(workspacePurgeMock.purgeUserAccountingData).toHaveBeenCalledWith('user-1');
    expect(userRepositoryMock.provisionStarterAccounts).toHaveBeenCalledWith(
      'user-1',
      'curr-base-usd',
    );
    expect(periodRepositoryMock.saveMany).toHaveBeenCalledTimes(1);
    expect(periodRepositoryMock.saveMany.mock.calls[0][0]).toHaveLength(12);
    expect(periodBalanceQueryMock.ensureDefaultBudgets).toHaveBeenCalledTimes(1);
    expect(periodBalanceQueryMock.ensureDefaultBudgets.mock.calls[0][1]).toHaveLength(12);
    expect(workspacePurgeMock.resetUserOnboarding).toHaveBeenCalledWith('user-1');

    const purgeOrder = workspacePurgeMock.purgeUserAccountingData.mock.invocationCallOrder[0];
    const seedAccountsOrder =
      userRepositoryMock.provisionStarterAccounts.mock.invocationCallOrder[0];
    const seedPeriodsOrder = periodRepositoryMock.saveMany.mock.invocationCallOrder[0];
    const resetOnboardingOrder = workspacePurgeMock.resetUserOnboarding.mock.invocationCallOrder[0];
    expect(seedAccountsOrder).toBeGreaterThan(purgeOrder);
    expect(seedPeriodsOrder).toBeGreaterThan(seedAccountsOrder);
    expect(resetOnboardingOrder).toBeGreaterThan(seedPeriodsOrder);
  });

  it('allows Google-only passwordless user to factory reset with valid googleIdToken and resets isOnboarded', async () => {
    const googleUser: Partial<User> = {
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

    const response = await useCase.execute(googleUser as User, {
      confirmationPhrase: FACTORY_RESET_PHRASE,
      googleIdToken: 'fresh-google-token',
    });

    expect(response.success).toBe(true);
    expect(googleTokenVerifierMock.verifyIdToken).toHaveBeenCalledWith('fresh-google-token');
    expect(workspacePurgeMock.resetUserOnboarding).toHaveBeenCalledWith('google-user-1');
  });

  it('rejects Google-only user factory reset when googleIdToken is missing or mismatched', async () => {
    const googleUser: Partial<User> = {
      id: 'google-user-1',
      email: 'google@example.com',
      passwordHash: null,
      googleId: 'g-123',
    };

    await expect(
      useCase.execute(googleUser as User, {
        confirmationPhrase: FACTORY_RESET_PHRASE,
      }),
    ).rejects.toThrow(DomainUnauthorizedException);

    googleTokenVerifierMock.verifyIdToken.mockResolvedValue({
      googleId: 'g-different',
      email: 'other@example.com',
      emailVerified: true,
      fullName: 'Other User',
      avatarUrl: null,
    });

    await expect(
      useCase.execute(googleUser as User, {
        confirmationPhrase: FACTORY_RESET_PHRASE,
        googleIdToken: 'other-google-token',
      }),
    ).rejects.toMatchObject({
      kind: 'UNAUTHORIZED',
      code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
    });
  });

  it('rejects Google-only user factory reset when googleIdToken iat is stale (>300s)', async () => {
    const googleUser: Partial<User> = {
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
      useCase.execute(googleUser as User, {
        confirmationPhrase: FACTORY_RESET_PHRASE,
        googleIdToken: 'stale-google-token',
      }),
    ).rejects.toMatchObject({
      kind: 'UNAUTHORIZED',
      code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
    });
  });
});
