import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { AccountPeriodBalance } from '../../../domain/models/period.model';
import { AccountPeriodBalanceRepository } from '../../../domain/repositories/account-period-balance.repository';
import { AccountPeriodBalanceEntity } from '../entities/account-period-balance.entity';
import { PeriodMapper } from '../mappers/period.mapper';

@Injectable()
export class TypeOrmAccountPeriodBalanceRepository extends AccountPeriodBalanceRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findOneByAccountAndPeriod(
    accountId: string,
    periodId: string,
  ): Promise<AccountPeriodBalance | null> {
    const manager = this.txManager.getManager();
    const entity = await manager.findOne(AccountPeriodBalanceEntity, {
      where: { accountId, periodId },
    });
    return entity ? PeriodMapper.balanceToDomain(entity) : null;
  }

  async findByPeriod(periodId: string): Promise<AccountPeriodBalance[]> {
    const manager = this.txManager.getManager();
    const entities = await manager.find(AccountPeriodBalanceEntity, {
      where: { periodId },
    });
    return entities.map((e) => PeriodMapper.balanceToDomain(e));
  }

  async findByAccountsAndPeriods(
    accountIds: string[],
    periodIds: string[],
  ): Promise<AccountPeriodBalance[]> {
    if (accountIds.length === 0 || periodIds.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const entities = await manager.find(AccountPeriodBalanceEntity, {
      where: {
        accountId: In(accountIds),
        periodId: In(periodIds),
      },
    });
    return entities.map((e) => PeriodMapper.balanceToDomain(e));
  }

  async save(balance: AccountPeriodBalance): Promise<AccountPeriodBalance> {
    const manager = this.txManager.getManager();
    const entity = PeriodMapper.balanceToPersistence(balance);
    const saved = await manager.save(AccountPeriodBalanceEntity, entity);
    return PeriodMapper.balanceToDomain(saved);
  }

  async saveMany(balances: AccountPeriodBalance[]): Promise<AccountPeriodBalance[]> {
    if (balances.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const entities = balances.map((b) => PeriodMapper.balanceToPersistence(b));
    const saved = await manager.save(AccountPeriodBalanceEntity, entities);
    const list = Array.isArray(saved) ? saved : [saved];
    return list.map((e) => PeriodMapper.balanceToDomain(e));
  }
}
