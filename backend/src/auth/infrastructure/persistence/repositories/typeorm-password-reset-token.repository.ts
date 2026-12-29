import { Injectable } from '@nestjs/common';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  CreatePasswordResetTokenData,
  PasswordResetTokenRepository,
} from '../../../domain/repositories/password-reset-token.repository';
import { PasswordResetToken } from '../../../domain/models/user.model';
import { PasswordResetTokenEntity } from '../entities/password-reset-token.entity';
import { toDomainPasswordResetToken } from '../mappers/user.mapper';

@Injectable()
export class TypeOrmPasswordResetTokenRepository extends PasswordResetTokenRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async createAndSave(data: CreatePasswordResetTokenData): Promise<PasswordResetToken> {
    const manager = this.txManager.getManager();
    const created = manager.create(PasswordResetTokenEntity, data);
    const saved = await manager.save(PasswordResetTokenEntity, created);
    return toDomainPasswordResetToken(saved);
  }

  async findActiveByTokenHash(tokenHash: string): Promise<PasswordResetToken | null> {
    const entity = await this.txManager.getManager().findOne(PasswordResetTokenEntity, {
      where: { tokenHash, used: false },
    });
    return entity ? toDomainPasswordResetToken(entity) : null;
  }

  async markUsed(id: string): Promise<void> {
    await this.txManager.getManager().update(PasswordResetTokenEntity, { id }, { used: true });
  }

  async invalidateAllActiveForUser(userId: string): Promise<void> {
    await this.txManager
      .getManager()
      .update(PasswordResetTokenEntity, { userId, used: false }, { used: true });
  }
}
