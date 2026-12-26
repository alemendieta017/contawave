import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { AuthErrorCode } from '@sistema-contable/shared';
import { AuthService } from '@/auth/application/auth.service';
import { GoogleTokenVerifierPort } from '@/auth/application/ports/google-token-verifier.port';
import { TokenSignerPort } from '@/auth/application/ports/token-signer.port';
import { RefreshTokenService } from '@/auth/application/refresh-token.service';
import { UserProfileMapper } from '@/auth/application/user-profile.mapper';
import { InvalidCurrentPasswordException } from '@/auth/domain/exceptions/auth.exception';
import { PasswordResetTokenRepository } from '@/auth/domain/repositories/password-reset-token.repository';
import { UserRepository } from '@/auth/domain/repositories/user.repository';
import { User } from '@/auth/domain/user.model';
import { UserCurrencyService } from '@/currencies/application/user-currency.service';
import { EmailPort } from '@/shared/application/ports/email.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainConflictException,
  DomainInternalException,
  DomainUnauthorizedException,
  DomainValidationException,
} from '@/shared/domain/exceptions/domain.exception';

describe('AuthService', () => {
  let service: AuthService;
  let userRepository: jest.Mocked<UserRepository>;
  let tokenRepository: jest.Mocked<PasswordResetTokenRepository>;
  let txManager: { runInTransaction: jest.Mock };
  let tokenSigner: jest.Mocked<TokenSignerPort>;
  let emailPort: jest.Mocked<EmailPort>;
  let userCurrencyService: any;
  let refreshTokenService: any;
  let googleTokenVerifierService: jest.Mocked<GoogleTokenVerifierPort>;

  beforeEach(async () => {
    userRepository = {
      findById: jest.fn(),
      findByEmail: jest.fn(),
      findByGoogleId: jest.fn(),
      createAndSave: jest.fn(async (dto) => ({
        ...dto,
        id: 'user-uuid',
        googleId: dto.googleId ?? null,
        avatarUrl: dto.avatarUrl ?? null,
        createdAt: new Date(),
        updatedAt: new Date(),
      })),
      save: jest.fn(async (user: User) => ({
        ...user,
        id: user.id || 'user-uuid',
      })),
      provisionStarterAccounts: jest.fn().mockResolvedValue(undefined),
    };

    tokenRepository = {
      createAndSave: jest.fn(async (dto) => ({
        ...dto,
        id: 'token-uuid',
        createdAt: new Date(),
      })),
      findActiveByTokenHash: jest.fn(),
      markUsed: jest.fn().mockResolvedValue(undefined),
      invalidateAllActiveForUser: jest.fn().mockResolvedValue(undefined),
    };

    txManager = {
      runInTransaction: jest.fn(async (work: () => Promise<unknown>) => work()),
    };

    tokenSigner = {
      sign: jest.fn().mockReturnValue('mock-jwt-token'),
    };

    emailPort = {
      sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
    };

    userCurrencyService = {
      getUserBaseCurrency: jest.fn().mockResolvedValue({
        id: 'currency-uuid',
        code: 'PYG',
        isBase: true,
      }),
    };

    refreshTokenService = {
      issueRefreshToken: jest.fn().mockResolvedValue({
        rawToken: 'mock-refresh-token',
        entity: { id: 'rt-uuid' },
      }),
      rotateRefreshToken: jest.fn().mockResolvedValue({
        rawToken: 'rotated-refresh-token',
        userId: 'user-uuid',
      }),
      revokeToken: jest.fn().mockResolvedValue(undefined),
      revokeAllForUser: jest.fn().mockResolvedValue(undefined),
    };

    googleTokenVerifierService = {
      verifyIdToken: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        UserProfileMapper,
        { provide: UserRepository, useValue: userRepository },
        { provide: PasswordResetTokenRepository, useValue: tokenRepository },
        { provide: TransactionManager, useValue: txManager },
        { provide: TokenSignerPort, useValue: tokenSigner },
        { provide: EmailPort, useValue: emailPort },
        { provide: UserCurrencyService, useValue: userCurrencyService },
        { provide: RefreshTokenService, useValue: refreshTokenService },
        { provide: GoogleTokenVerifierPort, useValue: googleTokenVerifierService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('register', () => {
    it('should register a new user successfully, provision starter accounts, and issue access + refresh tokens', async () => {
      userRepository.findByEmail.mockResolvedValue(null);

      const result = await service.register(
        {
          fullName: 'Juan Pérez',
          email: 'juan@example.com',
          password: 'Password123!',
        },
        { userAgent: 'Jest', ipAddress: '127.0.0.1' },
      );

      expect(result).toHaveProperty('access_token', 'mock-jwt-token');
      expect(result).toHaveProperty('rawRefreshToken', 'mock-refresh-token');
      expect(result.user).toEqual({
        id: 'user-uuid',
        fullName: 'Juan Pérez',
        email: 'juan@example.com',
        avatarUrl: null,
        isOnboarded: false,
        hasPassword: true,
        baseCurrencyId: null,
        baseCurrency: null,
        createdAt: expect.any(String),
      });

      expect(refreshTokenService.issueRefreshToken).toHaveBeenCalledWith('user-uuid', {
        userAgent: 'Jest',
        ipAddress: '127.0.0.1',
      });
      expect(txManager.runInTransaction).toHaveBeenCalledTimes(1);
      expect(userRepository.provisionStarterAccounts).toHaveBeenCalledWith(
        'user-uuid',
        'currency-uuid',
      );
    });

    it('should throw DomainConflictException if email is already registered', async () => {
      userRepository.findByEmail.mockResolvedValue({
        id: 'existing-id',
        email: 'juan@example.com',
      } as User);

      await expect(
        service.register({
          fullName: 'Juan Pérez',
          email: 'juan@example.com',
          password: 'Password123!',
        }),
      ).rejects.toThrow(DomainConflictException);
    });

    it('should throw DomainInternalException if no currency is configured', async () => {
      userRepository.findByEmail.mockResolvedValue(null);
      userCurrencyService.getUserBaseCurrency.mockRejectedValueOnce(
        new DomainInternalException('Base currency is not configured.'),
      );

      await expect(
        service.register({
          fullName: 'Juan Pérez',
          email: 'juan@example.com',
          password: 'Password123!',
        }),
      ).rejects.toThrow(DomainInternalException);
    });
  });

  describe('login', () => {
    it('should throw DomainUnauthorizedException if user not found', async () => {
      userRepository.findByEmail.mockResolvedValue(null);

      await expect(
        service.login({
          email: 'nonexistent@example.com',
          password: 'Password123!',
        }),
      ).rejects.toThrow(DomainUnauthorizedException);
    });

    it('should safely reject passwordless (Google-only) user with INVALID_CREDENTIALS without crashing', async () => {
      userRepository.findByEmail.mockResolvedValue({
        id: 'google-user-id',
        email: 'google@example.com',
        passwordHash: null,
        isActive: true,
      } as User);
      const compareSpy = jest.spyOn(bcrypt, 'compare');

      await expect(
        service.login({
          email: 'google@example.com',
          password: 'SomePassword123!',
        }),
      ).rejects.toMatchObject({
        kind: 'UNAUTHORIZED',
        code: AuthErrorCode.INVALID_CREDENTIALS,
      });
      expect(compareSpy).toHaveBeenCalledWith('SomePassword123!', expect.any(String));
    });

    it('should issue access and refresh tokens on valid credentials', async () => {
      userRepository.findByEmail.mockResolvedValue({
        id: 'user-uuid',
        fullName: 'Juan',
        email: 'juan@example.com',
        passwordHash: 'hashed',
        googleId: null,
        avatarUrl: null,
        isActive: true,
        isOnboarded: true,
        baseCurrencyId: 'cur-1',
        baseCurrency: {
          id: 'cur-1',
          code: 'PYG',
          name: 'Guaraní Paraguayo',
          symbol: '₲',
          rateToBase: 1,
          defaultRateToUsd: 7500,
          isBase: true,
          decimalPlaces: 0,
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      jest.spyOn(bcrypt, 'compare').mockImplementation(async () => true as never);

      const res = await service.login({ email: 'juan@example.com', password: 'secret' });

      expect(res.access_token).toBe('mock-jwt-token');
      expect(res.rawRefreshToken).toBe('mock-refresh-token');
      expect(res.user.hasPassword).toBe(true);
      expect(res.user.isOnboarded).toBe(true);
      expect(res.user.baseCurrency?.code).toBe('PYG');
    });
  });

  describe('refreshSession', () => {
    it('throws REFRESH_TOKEN_INVALID if rawToken is missing', async () => {
      await expect(service.refreshSession(undefined)).rejects.toMatchObject({
        kind: 'UNAUTHORIZED',
        code: AuthErrorCode.REFRESH_TOKEN_INVALID,
      });
    });

    it('rotates refresh token and returns fresh access token and user profile', async () => {
      userRepository.findById.mockResolvedValue({
        id: 'user-uuid',
        fullName: 'Juan',
        email: 'juan@example.com',
        passwordHash: null,
        googleId: null,
        avatarUrl: null,
        isActive: true,
        isOnboarded: false,
        baseCurrencyId: null,
        baseCurrency: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const result = await service.refreshSession('old-raw-token', { userAgent: 'Browser' });

      expect(refreshTokenService.rotateRefreshToken).toHaveBeenCalledWith('old-raw-token', {
        userAgent: 'Browser',
      });
      expect(result.access_token).toBe('mock-jwt-token');
      expect(result.rawRefreshToken).toBe('rotated-refresh-token');
      expect(result.user.hasPassword).toBe(false);
    });
  });

  describe('changePassword & resetPassword session revocation', () => {
    it('throws DomainValidationException with INVALID_CURRENT_PASSWORD if passwordless user calls changePassword', async () => {
      userRepository.findById.mockResolvedValue({
        id: 'user-uuid',
        passwordHash: null,
      } as User);
      const compareSpy = jest.spyOn(bcrypt, 'compare');

      await expect(
        service.changePassword('user-uuid', {
          currentPassword: 'old',
          newPassword: 'newPassword123',
        }),
      ).rejects.toMatchObject({
        kind: 'BAD_REQUEST',
        code: AuthErrorCode.INVALID_CURRENT_PASSWORD,
      });
      expect(compareSpy).not.toHaveBeenCalled();
    });

    it('throws InvalidCurrentPasswordException when current password does not match', async () => {
      userRepository.findById.mockResolvedValue({
        id: 'user-uuid',
        passwordHash: 'hashed',
      } as User);
      jest.spyOn(bcrypt, 'compare').mockImplementation(async () => false as never);

      await expect(
        service.changePassword('user-uuid', {
          currentPassword: 'wrongPassword',
          newPassword: 'newPassword123',
        }),
      ).rejects.toThrow(InvalidCurrentPasswordException);
    });

    it('revokes all prior refresh tokens and issues a fresh session inside transaction after changePassword', async () => {
      userRepository.findById.mockResolvedValue({
        id: 'user-uuid',
        passwordHash: 'hashed',
      } as User);
      jest.spyOn(bcrypt, 'compare').mockImplementation(async () => true as never);
      jest.spyOn(bcrypt, 'genSalt').mockImplementation(async () => 'salt' as never);
      jest.spyOn(bcrypt, 'hash').mockImplementation(async () => 'new-hashed' as never);

      const res = await service.changePassword(
        'user-uuid',
        {
          currentPassword: 'oldPassword',
          newPassword: 'newPassword123',
        },
        { userAgent: 'Chrome' },
      );

      expect(userRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'user-uuid',
          passwordHash: 'new-hashed',
        }),
      );
      expect(refreshTokenService.revokeAllForUser).toHaveBeenCalledWith('user-uuid');
      expect(refreshTokenService.issueRefreshToken).toHaveBeenCalledWith('user-uuid', {
        userAgent: 'Chrome',
      });
      expect(res).toEqual({
        message: 'Password updated successfully',
        rawRefreshToken: 'mock-refresh-token',
      });
    });

    it('revokes all refresh tokens inside transaction on resetPassword', async () => {
      const rawToken = 'reset-token';
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      tokenRepository.findActiveByTokenHash.mockResolvedValue({
        id: 'pr-1',
        userId: 'user-uuid',
        tokenHash,
        used: false,
        expiresAt: new Date(Date.now() + 60000),
        createdAt: new Date(),
      });
      userRepository.findById.mockResolvedValue({
        id: 'user-uuid',
        passwordHash: 'old-hash',
      } as User);
      jest.spyOn(bcrypt, 'genSalt').mockImplementation(async () => 'salt' as never);
      jest.spyOn(bcrypt, 'hash').mockImplementation(async () => 'new-hash' as never);

      await service.resetPassword({ token: rawToken, newPassword: 'newPassword123' });

      expect(tokenRepository.markUsed).toHaveBeenCalledWith('pr-1');
      expect(tokenRepository.invalidateAllActiveForUser).toHaveBeenCalledWith('user-uuid');
      expect(refreshTokenService.revokeAllForUser).toHaveBeenCalledWith('user-uuid');
    });
  });

  describe('loginWithGoogle & setPassword (SCO-49)', () => {
    it('creates a new passwordless Google user, provisions starter accounts, and issues tokens', async () => {
      googleTokenVerifierService.verifyIdToken.mockResolvedValue({
        googleId: 'g-100',
        email: 'nuevo@gmail.com',
        emailVerified: true,
        fullName: 'Usuario Google',
        avatarUrl: 'https://lh3.googleusercontent.com/pic.png',
      });
      userRepository.findByGoogleId.mockResolvedValue(null);
      userRepository.findByEmail.mockResolvedValue(null);

      const result = await service.loginWithGoogle('google-id-token', {
        userAgent: 'Chrome',
        ipAddress: '127.0.0.1',
      });

      expect(txManager.runInTransaction).toHaveBeenCalledTimes(1);
      expect(userRepository.createAndSave).toHaveBeenCalledWith(
        expect.objectContaining({
          email: 'nuevo@gmail.com',
          googleId: 'g-100',
          passwordHash: null,
          isOnboarded: false,
          baseCurrencyId: null,
        }),
      );
      expect(userRepository.provisionStarterAccounts).toHaveBeenCalledWith(
        'user-uuid',
        'currency-uuid',
      );
      expect(result.access_token).toBe('mock-jwt-token');
      expect(result.rawRefreshToken).toBe('mock-refresh-token');
      expect(result.user).toMatchObject({
        email: 'nuevo@gmail.com',
        hasPassword: false,
        isOnboarded: false,
        avatarUrl: 'https://lh3.googleusercontent.com/pic.png',
      });
    });

    it('auto-links Google ID to existing email/password user preserving passwordHash and isOnboarded', async () => {
      googleTokenVerifierService.verifyIdToken.mockResolvedValue({
        googleId: 'g-200',
        email: 'existing@example.com',
        emailVerified: true,
        fullName: 'Existing User',
        avatarUrl: 'https://lh3.googleusercontent.com/new-avatar.png',
      });

      const existingUser: User = {
        id: 'existing-uuid',
        fullName: 'Existing User',
        email: 'existing@example.com',
        passwordHash: 'existing-bcrypt-hash',
        googleId: null,
        avatarUrl: null,
        isOnboarded: true,
        baseCurrencyId: 'cur-1',
        baseCurrency: {
          id: 'cur-1',
          code: 'USD',
          name: 'Dólar',
          symbol: '$',
          rateToBase: 7500,
          defaultRateToUsd: 1,
          isBase: false,
          decimalPlaces: 2,
        },
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      userRepository.findByGoogleId.mockResolvedValueOnce(null);
      userRepository.findByEmail.mockResolvedValueOnce(existingUser);

      const result = await service.loginWithGoogle('google-id-token');

      expect(userRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'existing-uuid',
          googleId: 'g-200',
          passwordHash: 'existing-bcrypt-hash',
          isOnboarded: true,
          baseCurrencyId: 'cur-1',
          avatarUrl: 'https://lh3.googleusercontent.com/new-avatar.png',
        }),
      );
      expect(result.user.hasPassword).toBe(true);
      expect(result.user.isOnboarded).toBe(true);
    });

    it('rejects Google sign-in when email matches an account linked to a different googleId', async () => {
      googleTokenVerifierService.verifyIdToken.mockResolvedValue({
        googleId: 'g-attacker',
        email: 'existing@example.com',
        emailVerified: true,
        fullName: 'Attacker',
        avatarUrl: null,
      });

      userRepository.findByGoogleId.mockResolvedValueOnce(null);
      userRepository.findByEmail.mockResolvedValueOnce({
        id: 'existing-uuid',
        email: 'existing@example.com',
        googleId: 'g-original-owner',
        isActive: true,
      } as User);

      await expect(service.loginWithGoogle('google-id-token')).rejects.toMatchObject({
        kind: 'UNAUTHORIZED',
        code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
      });
      expect(userRepository.save).not.toHaveBeenCalled();
    });

    it('rejects inactive user signing in with Google', async () => {
      googleTokenVerifierService.verifyIdToken.mockResolvedValue({
        googleId: 'g-inactive',
        email: 'inactive@example.com',
        emailVerified: true,
        fullName: 'Inactive',
        avatarUrl: null,
      });

      userRepository.findByGoogleId.mockResolvedValueOnce({
        id: 'inactive-uuid',
        email: 'inactive@example.com',
        googleId: 'g-inactive',
        isActive: false,
      } as User);

      await expect(service.loginWithGoogle('google-id-token')).rejects.toThrow(
        DomainUnauthorizedException,
      );
    });

    it('sets local password for passwordless user', async () => {
      userRepository.findById.mockResolvedValue({
        id: 'user-uuid',
        passwordHash: null,
      } as User);
      jest.spyOn(bcrypt, 'genSalt').mockImplementation(async () => 'salt' as never);
      jest.spyOn(bcrypt, 'hash').mockImplementation(async () => 'hashed-new-pass' as never);

      const res = await service.setPassword('user-uuid', 'SecurePass123');

      expect(res).toEqual({ message: 'Password set successfully' });
      expect(userRepository.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'user-uuid',
          passwordHash: 'hashed-new-pass',
        }),
      );
    });

    it('throws PASSWORD_ALREADY_SET when user already has a local password', async () => {
      userRepository.findById.mockResolvedValue({
        id: 'user-uuid',
        passwordHash: 'already-hashed',
      } as User);

      await expect(service.setPassword('user-uuid', 'AnotherPass123')).rejects.toThrow(
        DomainValidationException,
      );
      await expect(service.setPassword('user-uuid', 'AnotherPass123')).rejects.toMatchObject({
        code: AuthErrorCode.PASSWORD_ALREADY_SET,
      });
    });
  });
});
