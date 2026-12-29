import { Injectable } from '@nestjs/common';
import * as crypto from 'crypto';
import { AuthErrorCode } from '@sistema-contable/shared';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { DomainUnauthorizedException } from '../../../shared/domain/exceptions/domain.exception';
import { RefreshToken } from '../../domain/models/user.model';
import { RefreshTokenRepository } from '../../domain/repositories/refresh-token.repository';

export interface RefreshTokenMetadata {
  userAgent?: string;
  ipAddress?: string;
}

@Injectable()
export class RefreshTokenService {
  constructor(
    private readonly refreshTokenRepository: RefreshTokenRepository,
    private readonly txManager: TransactionManager,
  ) {}

  private getTtlMs(): number {
    const parsed = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
    const ttlDays = Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
    return ttlDays * 86400_000;
  }

  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.refreshTokenRepository.revokeByFamily(familyId, new Date());
  }

  private async createAndSaveToken(
    userId: string,
    familyId: string,
    meta: RefreshTokenMetadata = {},
    now = new Date(),
  ): Promise<{ rawToken: string; entity: RefreshToken }> {
    const rawToken = crypto.randomBytes(48).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + this.getTtlMs());

    const saved = await this.refreshTokenRepository.createAndSave({
      userId,
      familyId,
      tokenHash,
      expiresAt,
      revokedAt: null,
      replacedByTokenId: null,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
    });

    return { rawToken, entity: saved };
  }

  async issueRefreshToken(
    userId: string,
    meta: RefreshTokenMetadata = {},
  ): Promise<{ rawToken: string; entity: RefreshToken }> {
    return this.createAndSaveToken(userId, crypto.randomUUID(), meta);
  }

  async rotateRefreshToken(
    rawToken: string,
    meta: RefreshTokenMetadata = {},
  ): Promise<{ rawToken: string; userId: string }> {
    const tokenHash = this.hashToken(rawToken);

    const outcome = await this.txManager.runInTransaction(async () => {
      const record = await this.refreshTokenRepository.findByTokenHashForUpdate(tokenHash);

      if (!record) {
        return { status: 'INVALID' as const };
      }

      if (record.revokedAt !== null) {
        return { status: 'REUSED' as const, familyId: record.familyId };
      }

      const now = new Date();
      if (record.expiresAt <= now) {
        return { status: 'EXPIRED' as const };
      }

      const { rawToken: nextRawToken, entity: successor } = await this.createAndSaveToken(
        record.userId,
        record.familyId,
        meta,
        now,
      );

      record.revokedAt = now;
      record.replacedByTokenId = successor.id;
      await this.refreshTokenRepository.save(record);

      return {
        status: 'OK' as const,
        rawToken: nextRawToken,
        userId: record.userId,
      };
    });

    if (outcome.status === 'INVALID') {
      throw new DomainUnauthorizedException(
        'Invalid refresh token',
        AuthErrorCode.REFRESH_TOKEN_INVALID,
      );
    }

    if (outcome.status === 'REUSED') {
      await this.revokeFamily(outcome.familyId);
      throw new DomainUnauthorizedException(
        'Refresh token reuse detected',
        AuthErrorCode.REFRESH_TOKEN_REUSED,
      );
    }

    if (outcome.status === 'EXPIRED') {
      throw new DomainUnauthorizedException(
        'Refresh token expired',
        AuthErrorCode.REFRESH_TOKEN_INVALID,
      );
    }

    return {
      rawToken: outcome.rawToken,
      userId: outcome.userId,
    };
  }

  async revokeToken(rawToken: string): Promise<void> {
    if (!rawToken) return;
    const tokenHash = this.hashToken(rawToken);
    await this.refreshTokenRepository.revokeByTokenHash(tokenHash, new Date());
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.refreshTokenRepository.revokeAllForUser(userId, new Date());
  }
}
