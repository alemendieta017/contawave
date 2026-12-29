import { toDomainCurrency } from '../../../../currencies/infrastructure/persistence/mappers/currency.mapper';
import { PasswordResetToken, RefreshToken, User } from '../../../domain/models/user.model';
import { PasswordResetTokenEntity } from '../entities/password-reset-token.entity';
import { RefreshTokenEntity } from '../entities/refresh-token.entity';
import { UserEntity } from '../entities/user.entity';

export function toDomainUser(entity: UserEntity): User {
  return {
    id: entity.id,
    fullName: entity.fullName,
    email: entity.email,
    passwordHash: entity.passwordHash,
    googleId: entity.googleId,
    avatarUrl: entity.avatarUrl,
    isOnboarded: Boolean(entity.isOnboarded),
    baseCurrencyId: entity.baseCurrencyId,
    baseCurrency: entity.baseCurrency ? toDomainCurrency(entity.baseCurrency) : null,
    isActive: Boolean(entity.isActive),
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

export function toDomainRefreshToken(entity: RefreshTokenEntity): RefreshToken {
  return {
    id: entity.id,
    userId: entity.userId,
    familyId: entity.familyId,
    tokenHash: entity.tokenHash,
    expiresAt: entity.expiresAt,
    revokedAt: entity.revokedAt,
    replacedByTokenId: entity.replacedByTokenId,
    userAgent: entity.userAgent,
    ipAddress: entity.ipAddress,
    createdAt: entity.createdAt,
  };
}

export function toDomainPasswordResetToken(entity: PasswordResetTokenEntity): PasswordResetToken {
  return {
    id: entity.id,
    userId: entity.userId,
    tokenHash: entity.tokenHash,
    expiresAt: entity.expiresAt,
    used: Boolean(entity.used),
    createdAt: entity.createdAt,
  };
}
