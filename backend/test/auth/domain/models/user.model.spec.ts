import { PasswordResetToken, RefreshToken, User } from '@/auth/domain/models/user.model';

describe('auth domain models', () => {
  it('represents local and OAuth User domain records', () => {
    const now = new Date('2026-08-01T00:00:00Z');
    const localUser: User = {
      id: 'u-1',
      fullName: 'Local User',
      email: 'local@contawave.dev',
      passwordHash: 'hash',
      googleId: null,
      avatarUrl: null,
      isOnboarded: true,
      baseCurrencyId: 'cur-1',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    const googleUser: User = {
      ...localUser,
      id: 'u-2',
      passwordHash: null,
      googleId: 'google-sub-1',
      avatarUrl: 'https://img.example.com/a.jpg',
      isOnboarded: false,
      baseCurrencyId: null,
    };

    expect(localUser.passwordHash).toBe('hash');
    expect(googleUser.passwordHash).toBeNull();
    expect(googleUser.googleId).toBe('google-sub-1');
  });

  it('represents RefreshToken and PasswordResetToken domain records', () => {
    const createdAt = new Date('2026-08-01T00:00:00Z');
    const expiresAt = new Date('2026-08-31T00:00:00Z');

    const refreshToken: RefreshToken = {
      id: 'rt-1',
      userId: 'u-1',
      familyId: 'fam-1',
      tokenHash: 'sha256-hash',
      expiresAt,
      revokedAt: null,
      replacedByTokenId: null,
      userAgent: 'Mozilla/5.0',
      ipAddress: '127.0.0.1',
      createdAt,
    };

    const resetToken: PasswordResetToken = {
      id: 'prt-1',
      userId: 'u-1',
      tokenHash: 'sha256-reset',
      expiresAt,
      used: false,
      createdAt,
    };

    expect(refreshToken.revokedAt).toBeNull();
    expect(refreshToken.familyId).toBe('fam-1');
    expect(resetToken.used).toBe(false);
  });
});
