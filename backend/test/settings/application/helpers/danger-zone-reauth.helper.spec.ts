import bcrypt from 'bcrypt';
import { AuthErrorCode } from '@sistema-contable/shared';
import { GoogleTokenVerifierPort } from '@/auth/application/ports/google-token-verifier.port';
import { InvalidCurrentPasswordException } from '@/auth/domain/exceptions/auth.exception';
import { UserRepository } from '@/auth/domain/repositories/user.repository';
import { User } from '@/auth/domain/models/user.model';
import {
  GOOGLE_REAUTH_MAX_AGE_SECONDS,
  resolveAndVerifyDangerZoneUser,
  verifyDangerZoneIdentity,
} from '@/settings/application/helpers/danger-zone-reauth.helper';
import {
  DomainUnauthorizedException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('danger-zone-reauth.helper', () => {
  let userRepoMock: jest.Mocked<Pick<UserRepository, 'findById'>>;
  let googleVerifierMock: jest.Mocked<GoogleTokenVerifierPort>;

  const passwordUser: User = {
    id: 'user-pw-1',
    fullName: 'Password User',
    email: 'pw@example.com',
    passwordHash: '$2b$10$hash',
    googleId: null,
    avatarUrl: null,
    isOnboarded: true,
    baseCurrencyId: 'curr-1',
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const googleUser: User = {
    ...passwordUser,
    id: 'user-g-1',
    email: 'GoogleUser@Example.com',
    passwordHash: null,
    googleId: 'g-sub-1',
  };

  beforeEach(() => {
    userRepoMock = {
      findById: jest.fn(),
    };
    googleVerifierMock = {
      verifyIdToken: jest.fn(),
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('resolveAndVerifyDangerZoneUser', () => {
    it('looks up user by string ID and throws EntityNotFoundException if missing', async () => {
      userRepoMock.findById.mockResolvedValue(null);

      await expect(
        resolveAndVerifyDangerZoneUser(
          'missing-id',
          userRepoMock as unknown as UserRepository,
          { currentPassword: 'secret' },
          googleVerifierMock,
        ),
      ).rejects.toThrow(EntityNotFoundException);
      expect(userRepoMock.findById).toHaveBeenCalledWith('missing-id');
    });

    it('resolves user by ID and verifies password without extra lookup when User object is passed', async () => {
      jest.spyOn(bcrypt, 'compare').mockImplementation(async () => true);
      userRepoMock.findById.mockResolvedValue(passwordUser);

      const fromId = await resolveAndVerifyDangerZoneUser(
        'user-pw-1',
        userRepoMock as unknown as UserRepository,
        { currentPassword: 'correct' },
        googleVerifierMock,
      );
      expect(fromId).toEqual({ userId: 'user-pw-1', user: passwordUser });

      const fromObj = await resolveAndVerifyDangerZoneUser(
        passwordUser,
        userRepoMock as unknown as UserRepository,
        { currentPassword: 'correct' },
        googleVerifierMock,
      );
      expect(fromObj).toEqual({ userId: 'user-pw-1', user: passwordUser });
      expect(userRepoMock.findById).toHaveBeenCalledTimes(1);
    });
  });

  describe('verifyDangerZoneIdentity', () => {
    it('throws InvalidCurrentPasswordException when currentPassword is missing or fails bcrypt compare', async () => {
      await expect(verifyDangerZoneIdentity(passwordUser, {}, googleVerifierMock)).rejects.toThrow(
        InvalidCurrentPasswordException,
      );

      jest.spyOn(bcrypt, 'compare').mockImplementation(async () => false);
      await expect(
        verifyDangerZoneIdentity(passwordUser, { currentPassword: 'wrong' }, googleVerifierMock),
      ).rejects.toThrow(InvalidCurrentPasswordException);
    });

    it('throws DomainUnauthorizedException with GOOGLE_TOKEN_INVALID when googleIdToken is blank', async () => {
      await expect(
        verifyDangerZoneIdentity(googleUser, { googleIdToken: '   ' }, googleVerifierMock),
      ).rejects.toMatchObject({
        kind: 'UNAUTHORIZED',
        code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
      });
      expect(googleVerifierMock.verifyIdToken).not.toHaveBeenCalled();
    });

    it('rejects expired Google token exceeding GOOGLE_REAUTH_MAX_AGE_SECONDS', async () => {
      googleVerifierMock.verifyIdToken.mockResolvedValue({
        googleId: 'g-sub-1',
        email: 'googleuser@example.com',
        emailVerified: true,
        fullName: 'Google User',
        avatarUrl: null,
        iat: Math.floor(Date.now() / 1000) - (GOOGLE_REAUTH_MAX_AGE_SECONDS + 5),
      });

      await expect(
        verifyDangerZoneIdentity(googleUser, { googleIdToken: 'stale' }, googleVerifierMock),
      ).rejects.toMatchObject({
        kind: 'UNAUTHORIZED',
        code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
      });
    });

    it('falls back to case-insensitive email match when user.googleId is null and rejects mismatches', async () => {
      const legacyEmailOnlyGoogleUser: User = { ...googleUser, googleId: null };

      googleVerifierMock.verifyIdToken.mockResolvedValueOnce({
        googleId: 'g-new',
        email: 'googleuser@example.com',
        emailVerified: true,
        fullName: 'Google User',
        avatarUrl: null,
        iat: Math.floor(Date.now() / 1000),
      });

      await expect(
        verifyDangerZoneIdentity(
          legacyEmailOnlyGoogleUser,
          { googleIdToken: 'valid' },
          googleVerifierMock,
        ),
      ).resolves.toBeUndefined();

      googleVerifierMock.verifyIdToken.mockResolvedValueOnce({
        googleId: 'g-new',
        email: 'attacker@example.com',
        emailVerified: true,
        fullName: 'Attacker',
        avatarUrl: null,
        iat: Math.floor(Date.now() / 1000),
      });

      await expect(
        verifyDangerZoneIdentity(
          legacyEmailOnlyGoogleUser,
          { googleIdToken: 'mismatch' },
          googleVerifierMock,
        ),
      ).rejects.toBeInstanceOf(DomainUnauthorizedException);
    });
  });
});
