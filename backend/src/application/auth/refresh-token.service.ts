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

  private getTtlMs(): number {
    const parsed = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
    const ttlDays = Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
    return ttlDays * 86400_000;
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

  private async createAndSaveToken(
    em: EntityManager,
    userId: string,
    familyId: string,
    meta: RefreshTokenMetadata = {},
    now = new Date(),
  ): Promise<{ rawToken: string; entity: RefreshTokenEntity }> {
    const rawToken = crypto.randomBytes(48).toString('base64url');
    const tokenHash = this.hashToken(rawToken);
    const expiresAt = new Date(now.getTime() + this.getTtlMs());

    const entity = em.create(RefreshTokenEntity, {
      userId,
      familyId,
      tokenHash,
      expiresAt,
      revokedAt: null,
      replacedByTokenId: null,
      userAgent: meta.userAgent ?? null,
      ipAddress: meta.ipAddress ?? null,
    });

    const saved = await em.save(RefreshTokenEntity, entity);
    return { rawToken, entity: saved };
  }

  async issueRefreshToken(
    userId: string,
    meta: RefreshTokenMetadata = {},
    em?: EntityManager,
  ): Promise<{ rawToken: string; entity: RefreshTokenEntity }> {
    return this.createAndSaveToken(
      em ?? this.refreshTokenRepository.manager,
      userId,
      crypto.randomUUID(),
      meta,
    );
  }

  async rotateRefreshToken(
    rawToken: string,
    meta: RefreshTokenMetadata = {},
  ): Promise<{ rawToken: string; userId: string }> {
    const tokenHash = this.hashToken(rawToken);

    const outcome = await this.dataSource.transaction(async (manager) => {
      const record = await manager.findOne(RefreshTokenEntity, {
        where: { tokenHash },
        lock: { mode: 'pessimistic_write' },
      });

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
        manager,
        record.userId,
        record.familyId,
        meta,
        now,
      );

      record.revokedAt = now;
      record.replacedByTokenId = successor.id;
      await manager.save(RefreshTokenEntity, record);

      return {
        status: 'OK' as const,
        rawToken: nextRawToken,
        userId: record.userId,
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
}
