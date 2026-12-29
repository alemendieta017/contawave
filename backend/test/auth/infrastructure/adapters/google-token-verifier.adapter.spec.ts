import { UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { AuthErrorCode } from '@sistema-contable/shared';
import { GoogleTokenVerifierAdapter } from '@/auth/infrastructure/adapters/google-token-verifier.adapter';

describe('GoogleTokenVerifierAdapter', () => {
  let service: GoogleTokenVerifierAdapter;
  const originalClientId = process.env.GOOGLE_CLIENT_ID;

  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
    service = new GoogleTokenVerifierAdapter();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalClientId === undefined) {
      delete process.env.GOOGLE_CLIENT_ID;
    } else {
      process.env.GOOGLE_CLIENT_ID = originalClientId;
    }
  });

  it('verifies a valid Google ID token and returns normalized user fields including iat', async () => {
    const verifySpy = jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({
        sub: 'google-sub-123',
        email: '  Juan.Perez@Gmail.com ',
        email_verified: true,
        name: '  Juan Pérez  ',
        picture: 'https://lh3.googleusercontent.com/avatar.png',
        iat: 1700000000,
      }),
    } as never);

    const result = await service.verifyIdToken('valid-id-token');

    expect(verifySpy).toHaveBeenCalledWith({
      idToken: 'valid-id-token',
      audience: 'test-google-client-id.apps.googleusercontent.com',
    });
    expect(result).toEqual({
      googleId: 'google-sub-123',
      email: 'juan.perez@gmail.com',
      emailVerified: true,
      fullName: 'Juan Pérez',
      avatarUrl: 'https://lh3.googleusercontent.com/avatar.png',
      iat: 1700000000,
    });
  });

  it('falls back to email local-part when Google name claim is absent', async () => {
    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({
        sub: 'google-sub-456',
        email: 'maria@example.com',
        email_verified: true,
      }),
    } as never);

    const result = await service.verifyIdToken('valid-id-token');

    expect(result).toEqual({
      googleId: 'google-sub-456',
      email: 'maria@example.com',
      emailVerified: true,
      fullName: 'maria',
      avatarUrl: null,
      iat: undefined,
    });
  });

  it('throws GOOGLE_EMAIL_NOT_VERIFIED when email_verified is false', async () => {
    jest.spyOn(OAuth2Client.prototype, 'verifyIdToken').mockResolvedValue({
      getPayload: () => ({
        sub: 'google-sub-789',
        email: 'unverified@example.com',
        email_verified: false,
      }),
    } as never);

    await expect(service.verifyIdToken('unverified-token')).rejects.toMatchObject({
      status: 401,
      response: { code: AuthErrorCode.GOOGLE_EMAIL_NOT_VERIFIED },
    });
  });

  it('throws GOOGLE_TOKEN_INVALID when signature or audience verification fails', async () => {
    jest
      .spyOn(OAuth2Client.prototype, 'verifyIdToken')
      .mockImplementation(() => Promise.reject(new Error('Invalid token signature')));

    await expect(service.verifyIdToken('invalid-token')).rejects.toMatchObject({
      status: 401,
      response: { code: AuthErrorCode.GOOGLE_TOKEN_INVALID },
    });
  });

  it('throws GOOGLE_TOKEN_INVALID when GOOGLE_CLIENT_ID is missing', async () => {
    delete process.env.GOOGLE_CLIENT_ID;

    await expect(service.verifyIdToken('some-token')).rejects.toThrow(UnauthorizedException);
    await expect(service.verifyIdToken('some-token')).rejects.toMatchObject({
      response: { code: AuthErrorCode.GOOGLE_TOKEN_INVALID },
    });
  });

  it('throws GOOGLE_TOKEN_INVALID when idToken is empty', async () => {
    await expect(service.verifyIdToken('   ')).rejects.toMatchObject({
      response: { code: AuthErrorCode.GOOGLE_TOKEN_INVALID },
    });
  });
});
