import { Test, TestingModule } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { AuthErrorCode, DangerZoneAction, DELETE_ACCOUNT_PHRASE } from '@sistema-contable/shared';
import { GoogleTokenVerifierPort } from '@/auth/application/ports/google-token-verifier.port';
import { InvalidCurrentPasswordException } from '@/auth/domain/exceptions/auth.exception';
import { UserRepository } from '@/auth/domain/repositories/user.repository';
import { User } from '@/auth/domain/models/user.model';
import { DeleteUserAccountUseCase } from '@/settings/application/use-cases/delete-account.use-case';
import { WorkspacePurgePort } from '@/settings/application/ports/workspace-purge.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainUnauthorizedException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('DeleteUserAccountUseCase (US3)', () => {
  let useCase: DeleteUserAccountUseCase;
  let userRepositoryMock: jest.Mocked<Pick<UserRepository, 'findById'>>;
  let workspacePurgeMock: jest.Mocked<WorkspacePurgePort>;
  let googleTokenVerifierMock: jest.Mocked<GoogleTokenVerifierPort>;
  let txManagerMock: TransactionManager;

  beforeEach(async () => {
    txManagerMock = {
      runInTransaction: jest.fn(async <T>(work: () => Promise<T>): Promise<T> => work()),
    };

    userRepositoryMock = {
      findById: jest.fn(),
    };

    workspacePurgeMock = {
      purgeUserAccountingData: jest.fn().mockResolvedValue(undefined),
      purgeUserAndTokens: jest.fn().mockResolvedValue(undefined),
      resetUserOnboarding: jest.fn().mockResolvedValue(undefined),
    };

    googleTokenVerifierMock = {
      verifyIdToken: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        DeleteUserAccountUseCase,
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
          provide: GoogleTokenVerifierPort,
          useValue: googleTokenVerifierMock,
        },
      ],
    }).compile();

    useCase = module.get<DeleteUserAccountUseCase>(DeleteUserAccountUseCase);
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
        confirmationPhrase: DELETE_ACCOUNT_PHRASE,
        currentPassword: 'wrongPassword',
      }),
    ).rejects.toThrow(InvalidCurrentPasswordException);
  });

  it('should throw EntityNotFoundException if user id is passed and user does not exist in DB', async () => {
    userRepositoryMock.findById.mockResolvedValue(null);

    await expect(
      useCase.execute('non-existent-id', {
        confirmationPhrase: DELETE_ACCOUNT_PHRASE,
        currentPassword: 'anyPassword',
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('should atomically purge all user records, tokens, and the user entity upon valid password', async () => {
    const user: Partial<User> = {
      id: 'user-1',
      email: 'user@example.com',
      passwordHash: '$2b$10$hashedpassword',
    };

    jest.spyOn(bcrypt, 'compare').mockImplementation(() => Promise.resolve(true) as any);

    const response = await useCase.execute(user as User, {
      confirmationPhrase: DELETE_ACCOUNT_PHRASE,
      currentPassword: 'correctPassword',
    });

    expect(response.success).toBe(true);
    expect(response.action).toBe(DangerZoneAction.DELETE_ACCOUNT);
    expect(response.message).toContain('eliminados permanentemente');

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'SERIALIZABLE',
    });
    expect(workspacePurgeMock.purgeUserAccountingData).toHaveBeenCalledWith('user-1');
    expect(workspacePurgeMock.purgeUserAndTokens).toHaveBeenCalledWith('user-1');

    const accountingOrder = workspacePurgeMock.purgeUserAccountingData.mock.invocationCallOrder[0];
    const userPurgeOrder = workspacePurgeMock.purgeUserAndTokens.mock.invocationCallOrder[0];
    expect(userPurgeOrder).toBeGreaterThan(accountingOrder);
  });

  it('allows Google-only passwordless user to delete account with valid googleIdToken', async () => {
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
      iat: Math.floor(Date.now() / 1000),
    });

    const response = await useCase.execute(googleUser as User, {
      confirmationPhrase: DELETE_ACCOUNT_PHRASE,
      googleIdToken: 'fresh-google-token',
    });

    expect(response.success).toBe(true);
    expect(googleTokenVerifierMock.verifyIdToken).toHaveBeenCalledWith('fresh-google-token');
    expect(workspacePurgeMock.purgeUserAccountingData).toHaveBeenCalledWith('google-user-1');
    expect(workspacePurgeMock.purgeUserAndTokens).toHaveBeenCalledWith('google-user-1');
  });

  it('rejects Google-only account deletion when googleIdToken is missing or mismatched', async () => {
    const googleUser: Partial<User> = {
      id: 'google-user-1',
      email: 'google@example.com',
      passwordHash: null,
      googleId: 'g-123',
    };

    await expect(
      useCase.execute(googleUser as User, {
        confirmationPhrase: DELETE_ACCOUNT_PHRASE,
      }),
    ).rejects.toThrow(DomainUnauthorizedException);

    googleTokenVerifierMock.verifyIdToken.mockResolvedValue({
      googleId: 'g-wrong',
      email: 'wrong@example.com',
      emailVerified: true,
      fullName: 'Wrong User',
      avatarUrl: null,
    });

    await expect(
      useCase.execute(googleUser as User, {
        confirmationPhrase: DELETE_ACCOUNT_PHRASE,
        googleIdToken: 'wrong-token',
      }),
    ).rejects.toMatchObject({
      kind: 'UNAUTHORIZED',
      code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
    });
  });

  it('rejects Google-only account deletion when googleIdToken iat is stale (>300s)', async () => {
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
        confirmationPhrase: DELETE_ACCOUNT_PHRASE,
        googleIdToken: 'stale-google-token',
      }),
    ).rejects.toMatchObject({
      kind: 'UNAUTHORIZED',
      code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
    });
  });
});
