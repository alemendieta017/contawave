import { PasswordResetTokenEntity } from '@/auth/infrastructure/persistence/entities/password-reset-token.entity';
import { RefreshTokenEntity } from '@/auth/infrastructure/persistence/entities/refresh-token.entity';
import { UserEntity } from '@/auth/infrastructure/persistence/entities/user.entity';
import {
  toDomainPasswordResetToken,
  toDomainRefreshToken,
  toDomainUser,
} from '@/auth/infrastructure/persistence/mappers/user.mapper';
import { CurrencyEntity } from '@/currencies/infrastructure/persistence/entities/currency.entity';

describe('user.mapper', () => {
  describe('toDomainUser', () => {
    it('maps UserEntity with nested baseCurrency and coerces boolean flags', () => {
      const createdAt = new Date('2026-01-10T00:00:00Z');
      const updatedAt = new Date('2026-01-11T00:00:00Z');
      const currencyEntity = {
        id: 'cur-pyg',
        code: 'PYG',
        name: 'Guaraní',
        symbol: '₲',
        rateToBase: '1.0000' as unknown as number,
        defaultRateToUsd: '7500.000000' as unknown as number,
        isBase: true,
        decimalPlaces: 0,
      } as CurrencyEntity;

      const entity = {
        id: 'user-1',
        fullName: 'Ada Lovelace',
        email: 'ada@contawave.dev',
        passwordHash: 'hashed',
        googleId: null,
        avatarUrl: 'https://example.com/a.png',
        isOnboarded: 1 as unknown as boolean,
        baseCurrencyId: 'cur-pyg',
        baseCurrency: currencyEntity,
        isActive: 1 as unknown as boolean,
        createdAt,
        updatedAt,
      } as UserEntity;

      const domain = toDomainUser(entity);

      expect(domain).toEqual({
        id: 'user-1',
        fullName: 'Ada Lovelace',
        email: 'ada@contawave.dev',
        passwordHash: 'hashed',
        googleId: null,
        avatarUrl: 'https://example.com/a.png',
        isOnboarded: true,
        baseCurrencyId: 'cur-pyg',
        baseCurrency: {
          id: 'cur-pyg',
          code: 'PYG',
          name: 'Guaraní',
          symbol: '₲',
          rateToBase: 1,
          defaultRateToUsd: 7500,
          isBase: true,
          decimalPlaces: 0,
        },
        isActive: true,
        createdAt,
        updatedAt,
      });
    });

    it('maps null baseCurrency when relation is not loaded', () => {
      const entity = {
        id: 'user-2',
        fullName: 'Grace Hopper',
        email: 'grace@contawave.dev',
        passwordHash: null,
        googleId: 'google-grace',
        avatarUrl: null,
        isOnboarded: false,
        baseCurrencyId: null,
        isActive: false,
        createdAt: new Date('2026-02-01T00:00:00Z'),
        updatedAt: new Date('2026-02-01T00:00:00Z'),
      } as UserEntity;

      const domain = toDomainUser(entity);
      expect(domain.baseCurrency).toBeNull();
      expect(domain.isOnboarded).toBe(false);
      expect(domain.isActive).toBe(false);
    });
  });

  describe('toDomainRefreshToken', () => {
    it('maps RefreshTokenEntity preserving nullable metadata', () => {
      const expiresAt = new Date('2026-09-01T00:00:00Z');
      const revokedAt = new Date('2026-08-15T00:00:00Z');
      const createdAt = new Date('2026-08-01T00:00:00Z');

      const entity = {
        id: 'rt-1',
        userId: 'user-1',
        familyId: 'fam-1',
        tokenHash: 'hash-1',
        expiresAt,
        revokedAt,
        replacedByTokenId: 'rt-2',
        userAgent: 'Chrome',
        ipAddress: '10.0.0.5',
        createdAt,
      } as RefreshTokenEntity;

      expect(toDomainRefreshToken(entity)).toEqual({
        id: 'rt-1',
        userId: 'user-1',
        familyId: 'fam-1',
        tokenHash: 'hash-1',
        expiresAt,
        revokedAt,
        replacedByTokenId: 'rt-2',
        userAgent: 'Chrome',
        ipAddress: '10.0.0.5',
        createdAt,
      });
    });
  });

  describe('toDomainPasswordResetToken', () => {
    it('maps PasswordResetTokenEntity and coerces used boolean', () => {
      const expiresAt = new Date('2026-08-01T01:00:00Z');
      const createdAt = new Date('2026-08-01T00:00:00Z');

      const entity = {
        id: 'prt-1',
        userId: 'user-1',
        tokenHash: 'reset-hash',
        expiresAt,
        used: 0 as unknown as boolean,
        createdAt,
      } as PasswordResetTokenEntity;

      expect(toDomainPasswordResetToken(entity)).toEqual({
        id: 'prt-1',
        userId: 'user-1',
        tokenHash: 'reset-hash',
        expiresAt,
        used: false,
        createdAt,
      });
    });
  });
});
