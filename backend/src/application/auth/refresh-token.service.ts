import { Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, IsNull, Repository } from 'typeorm';
import * as crypto from 'crypto';
import { AuthErrorCode } from '@sistema-contable/shared';
import { RefreshTokenEntity } from '../../infrastructure/database/entities/refresh-token.entity';

export interface RefreshTokenMetadata {
  userAgent?: string;
  ipAddress?: string;
}

@Injectable()
export class RefreshTokenService {
  constructor(
    @InjectRepository(RefreshTokenEntity)
    private readonly refreshTokenRepository: Repository<RefreshTokenEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
  ) {}

  private getTtlDays(): number {
    const parsed = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
  }

  private getTtlMs(): number {
    return this.getTtlDays() * 86400_000;
  }

  private hashToken(rawToken: string): string {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.refreshTokenRepository.update(
      { familyId, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  async issueRefreshToken(
    userId: string,
    meta: RefreshTokenMetadata = {},
    familyId?: string,
  ): Promise<{ rawToken: string; entity: RefreshTokenEntity }> {
    const rawToken = crypto.randomBytes(48).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    const resolvedFamilyId = familyId || crypto.randomUUID();
    const expiresAt = new Date(Date.now() + this.getTtlMs());

    const entity = this.refreshTokenRepository.create({
      userId,
      familyId: resolvedFamilyId,
      tokenHash,
      expiresAt,
      revokedAt: null,
      replacedByTokenId: null,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
    });

    const saved = await this.refreshTokenRepository.save(entity);
    return { rawToken, entity: saved };
  }

  async rotateRefreshToken(
    rawToken: string,
    meta: RefreshTokenMetadata = {},
  ): Promise<{ rawToken: string; userId: string }> {
    const tokenHash = this.hashToken(rawToken);
    const existing = await this.refreshTokenRepository.findOne({ where: { tokenHash } });

    if (!existing) {
      throw new UnauthorizedException({
        code: AuthErrorCode.REFRESH_TOKEN_INVALID,
        message: 'Invalid refresh token',
      });
    }

    if (existing.revokedAt !== null) {
      await this.revokeFamily(existing.familyId);
      throw new UnauthorizedException({
        code: AuthErrorCode.REFRESH_TOKEN_REUSED,
        message: 'Refresh token reuse detected',
      });
    }

    const now = new Date();
    if (existing.expiresAt <= now) {
      existing.revokedAt = now;
      await this.refreshTokenRepository.save(existing);
      throw new UnauthorizedException({
        code: AuthErrorCode.REFRESH_TOKEN_INVALID,
        message: 'Refresh token expired',
      });
    }

    const outcome = await this.dataSource.transaction(async (manager) => {
      const locked = await manager.findOne(RefreshTokenEntity, {
        where: { id: existing.id },
        lock: { mode: 'pessimistic_write' },
      });

      if (!locked) {
        return { status: 'INVALID' as const };
      }

      if (locked.revokedAt !== null) {
        return { status: 'REUSED' as const, familyId: locked.familyId };
      }

      const txNow = new Date();
      if (locked.expiresAt <= txNow) {
        locked.revokedAt = txNow;
        await manager.save(RefreshTokenEntity, locked);
        return { status: 'EXPIRED' as const };
      }

      const nextRawToken = crypto.randomBytes(48).toString('base64url');
      const nextTokenHash = this.hashToken(nextRawToken);
      const nextExpiresAt = new Date(txNow.getTime() + this.getTtlMs());

      const successor = manager.create(RefreshTokenEntity, {
        userId: locked.userId,
        familyId: locked.familyId,
        tokenHash: nextTokenHash,
        expiresAt: nextExpiresAt,
        revokedAt: null,
        replacedByTokenId: null,
        userAgent: meta.userAgent ?? null,
        ipAddress: meta.ipAddress ?? null,
      });

      const savedSuccessor = await manager.save(RefreshTokenEntity, successor);

      locked.revokedAt = txNow;
      locked.replacedByTokenId = savedSuccessor.id;
      await manager.save(RefreshTokenEntity, locked);

      return {
        status: 'OK' as const,
        rawToken: nextRawToken,
        userId: locked.userId,
      };
    });

    if (outcome.status === 'INVALID') {
      throw new UnauthorizedException({
        code: AuthErrorCode.REFRESH_TOKEN_INVALID,
        message: 'Invalid refresh token',
      });
    }

    if (outcome.status === 'REUSED') {
      await this.revokeFamily(outcome.familyId);
      throw new UnauthorizedException({
        code: AuthErrorCode.REFRESH_TOKEN_REUSED,
        message: 'Refresh token reuse detected',
      });
    }

    if (outcome.status === 'EXPIRED') {
      throw new UnauthorizedException({
        code: AuthErrorCode.REFRESH_TOKEN_INVALID,
        message: 'Refresh token expired',
      });
    }

    return {
      rawToken: outcome.rawToken,
      userId: outcome.userId,
    };
  }

  async revokeToken(rawToken: string): Promise<void> {
    if (!rawToken) return;
    const tokenHash = this.hashToken(rawToken);
    await this.refreshTokenRepository.update(
      { tokenHash, revokedAt: IsNull() },
      { revokedAt: new Date() },
    );
  }

  async revokeAllForUser(userId: string, em?: EntityManager): Promise<void> {
    const now = new Date();
    if (em) {
      await em.update(RefreshTokenEntity, { userId, revokedAt: IsNull() }, { revokedAt: now });
      return;
    }
    await this.refreshTokenRepository.update({ userId, revokedAt: IsNull() }, { revokedAt: now });
  }

  getCookieName(): string {
    return 'cw_refresh';
  }

  getCookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: process.env.NODE_ENV === 'production',
      path: '/api/v1/auth',
      maxAge: this.getTtlMs(),
    };
  }

  getClearCookieOptions() {
    return {
      httpOnly: true,
      sameSite: 'lax' as const,
      secure: process.env.NODE_ENV === 'production',
      path: '/api/v1/auth',
    };
  }
}
