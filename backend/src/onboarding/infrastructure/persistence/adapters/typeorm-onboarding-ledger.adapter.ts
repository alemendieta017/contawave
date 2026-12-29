import { Injectable } from '@nestjs/common';
import { Account } from '../../../../accounts/domain/models/account.model';
import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { AccountMapper } from '../../../../accounts/infrastructure/persistence/mappers/account.mapper';
import { User } from '../../../../auth/domain/models/user.model';
import { UserEntity } from '../../../../auth/infrastructure/persistence/entities/user.entity';
import { toDomainUser } from '../../../../auth/infrastructure/persistence/mappers/user.mapper';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { OnboardingLedgerPort } from '../../../application/ports/onboarding-ledger.port';

@Injectable()
export class TypeOrmOnboardingLedgerAdapter extends OnboardingLedgerPort {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findUserForUpdate(userId: string): Promise<User | null> {
    const entity = await this.txManager.getManager().findOne(UserEntity, {
      where: { id: userId },
      lock: { mode: 'pessimistic_write' },
    });
    return entity ? toDomainUser(entity) : null;
  }

  async saveAccounts(accounts: Account[]): Promise<Account[]> {
    if (accounts.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const entities = accounts.map((acc) =>
      manager.create(AccountEntity, AccountMapper.toPersistence(acc)),
    );
    const saved = await manager.save(AccountEntity, entities);
    return saved.map((entity) => AccountMapper.toDomain(entity));
  }
}
