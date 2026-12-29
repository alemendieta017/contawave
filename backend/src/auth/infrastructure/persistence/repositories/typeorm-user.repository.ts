import { Injectable } from '@nestjs/common';
import { AccountStatus, DEFAULT_STARTER_ACCOUNTS } from '@sistema-contable/shared';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { CreateUserData, UserRepository } from '../../../domain/repositories/user.repository';
import { User } from '../../../domain/models/user.model';
import { UserEntity } from '../entities/user.entity';
import { toDomainUser } from '../mappers/user.mapper';

@Injectable()
export class TypeOrmUserRepository extends UserRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findById(id: string, includeBaseCurrency = false): Promise<User | null> {
    const entity = await this.txManager.getManager().findOne(UserEntity, {
      where: { id },
      relations: includeBaseCurrency ? ['baseCurrency'] : undefined,
    });
    return entity ? toDomainUser(entity) : null;
  }

  async findByEmail(email: string, includeBaseCurrency = false): Promise<User | null> {
    const entity = await this.txManager.getManager().findOne(UserEntity, {
      where: { email },
      relations: includeBaseCurrency ? ['baseCurrency'] : undefined,
    });
    return entity ? toDomainUser(entity) : null;
  }

  async findByGoogleId(googleId: string, includeBaseCurrency = false): Promise<User | null> {
    const entity = await this.txManager.getManager().findOne(UserEntity, {
      where: { googleId },
      relations: includeBaseCurrency ? ['baseCurrency'] : undefined,
    });
    return entity ? toDomainUser(entity) : null;
  }

  async createAndSave(data: CreateUserData): Promise<User> {
    const manager = this.txManager.getManager();
    const created = manager.create(UserEntity, data);
    const saved = await manager.save(UserEntity, created);
    return toDomainUser(saved);
  }

  async save(user: User): Promise<User> {
    const manager = this.txManager.getManager();
    const saved = await manager.save(UserEntity, {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      passwordHash: user.passwordHash,
      googleId: user.googleId,
      avatarUrl: user.avatarUrl,
      isOnboarded: user.isOnboarded,
      baseCurrencyId: user.baseCurrencyId,
      isActive: user.isActive,
    });

    const mapped = toDomainUser(saved);
    return {
      ...mapped,
      baseCurrency: user.baseCurrency ?? mapped.baseCurrency ?? null,
    };
  }

  async provisionStarterAccounts(userId: string, baseCurrencyId: string): Promise<void> {
    if (DEFAULT_STARTER_ACCOUNTS.length === 0) {
      return;
    }

    const manager = this.txManager.getManager();
    const valuesSql: string[] = [];
    const params: unknown[] = [];

    for (const item of DEFAULT_STARTER_ACCOUNTS) {
      const offset = params.length;
      valuesSql.push(
        `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10}, $${offset + 11})`,
      );
      params.push(
        userId,
        item.name,
        item.type,
        baseCurrencyId,
        AccountStatus.ACTIVE,
        Boolean(item.isCashOrBank),
        item.systemRole || null,
        Boolean(item.isControlAccount),
        item.controlType || null,
        null,
        null,
      );
    }

    await manager.query(
      `INSERT INTO "accounts" ("user_id", "name", "type", "currency_id", "status", "is_cash_or_bank", "system_role", "is_control_account", "control_type", "metadata", "parent_id") VALUES ${valuesSql.join(', ')}`,
      params,
    );
  }
}
