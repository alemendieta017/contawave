import { Injectable } from '@nestjs/common';
import { FindOptionsWhere } from 'typeorm';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  Account,
  AccountStatusValue,
  AccountType,
  SystemRole,
} from '../../../domain/models/account.model';
import { AccountRepository } from '../../../domain/repositories/account.repository';
import { AccountEntity } from '../entities/account.entity';
import { AccountMapper } from '../mappers/account.mapper';

@Injectable()
export class TypeOrmAccountRepository extends AccountRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findById(id: string, userId: string): Promise<Account | null> {
    const entity = await this.txManager.getManager().findOne(AccountEntity, {
      where: { id, userId },
    });
    return entity ? AccountMapper.toDomain(entity) : null;
  }

  async findByIdForUpdate(id: string, userId: string): Promise<Account | null> {
    const entity = await this.txManager.getManager().findOne(AccountEntity, {
      where: { id, userId },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? AccountMapper.toDomain(entity) : null;
  }

  async findBySystemRoleForUpdate(userId: string, role: SystemRole): Promise<Account | null> {
    const entity = await this.txManager.getManager().findOne(AccountEntity, {
      where: { userId, systemRole: role },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? AccountMapper.toDomain(entity) : null;
  }

  async findByNameAndTypeForUpdate(
    userId: string,
    name: string,
    type: AccountType,
  ): Promise<Account | null> {
    const entity = await this.txManager.getManager().findOne(AccountEntity, {
      where: { userId, name, type },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? AccountMapper.toDomain(entity) : null;
  }

  async findByUser(userId: string, status?: AccountStatusValue | 'ALL'): Promise<Account[]> {
    const where: FindOptionsWhere<AccountEntity> = { userId };
    if (status === 'INACTIVE') {
      where.status = 'INACTIVE';
    } else if (status !== 'ALL') {
      where.status = 'ACTIVE';
    }
    const entities = await this.txManager.getManager().find(AccountEntity, {
      where,
      order: { name: 'ASC' },
    });
    return entities.map((e) => AccountMapper.toDomain(e));
  }

  async save(account: Account): Promise<Account> {
    const manager = this.txManager.getManager();
    const payload = AccountMapper.toPersistence(account);
    const created = manager.create(AccountEntity, payload);
    const saved = await manager.save(AccountEntity, created);
    return AccountMapper.toDomain(saved);
  }

  async delete(id: string): Promise<void> {
    await this.txManager.getManager().delete(AccountEntity, { id });
  }

  async countJournalEntries(accountId: string): Promise<number> {
    const rows = await this.txManager
      .getManager()
      .query<Array<{ count: string }>>(
        `SELECT COUNT(*)::text AS "count" FROM "journal_entries" WHERE "account_id" = $1`,
        [accountId],
      );
    return Number(rows[0]?.count ?? 0);
  }

  async countChildAccounts(parentId: string): Promise<number> {
    return this.txManager.getManager().count(AccountEntity, {
      where: { parentId },
    });
  }
}
