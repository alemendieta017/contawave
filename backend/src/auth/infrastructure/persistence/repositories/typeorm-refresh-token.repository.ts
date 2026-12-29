import { Injectable } from '@nestjs/common';
import { IsNull } from 'typeorm';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  CreateRefreshTokenData,
  RefreshTokenRepository,
} from '../../../domain/repositories/refresh-token.repository';
import { RefreshToken } from '../../../domain/models/user.model';
import { RefreshTokenEntity } from '../entities/refresh-token.entity';
import { toDomainRefreshToken } from '../mappers/user.mapper';

@Injectable()
export class TypeOrmRefreshTokenRepository extends RefreshTokenRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async createAndSave(data: CreateRefreshTokenData): Promise<RefreshToken> {
    const manager = this.txManager.getManager();
    const created = manager.create(RefreshTokenEntity, data);
    const saved = await manager.save(RefreshTokenEntity, created);
    return toDomainRefreshToken(saved);
  }

  async findByTokenHashForUpdate(tokenHash: string): Promise<RefreshToken | null> {
    const entity = await this.txManager.getManager().findOne(RefreshTokenEntity, {
      where: { tokenHash },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? toDomainRefreshToken(entity) : null;
  }

  async save(token: RefreshToken): Promise<RefreshToken> {
    const manager = this.txManager.getManager();
    const saved = await manager.save(RefreshTokenEntity, token);
    return toDomainRefreshToken(saved);
  }

  async revokeByFamily(familyId: string, revokedAt: Date): Promise<void> {
    await this.txManager
      .getManager()
      .update(RefreshTokenEntity, { familyId, revokedAt: IsNull() }, { revokedAt });
  }

  async revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void> {
    await this.txManager
      .getManager()
      .update(RefreshTokenEntity, { tokenHash, revokedAt: IsNull() }, { revokedAt });
  }

  async revokeAllForUser(userId: string, revokedAt: Date): Promise<void> {
    await this.txManager
      .getManager()
      .update(RefreshTokenEntity, { userId, revokedAt: IsNull() }, { revokedAt });
  }
}
