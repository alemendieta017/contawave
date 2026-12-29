import { Injectable } from '@nestjs/common';
import { LessThan } from 'typeorm';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { Period } from '../../../domain/models/period.model';
import { PeriodRepository } from '../../../domain/repositories/period.repository';
import { PeriodEntity } from '../entities/period.entity';
import { PeriodMapper } from '../mappers/period.mapper';

@Injectable()
export class TypeOrmPeriodRepository extends PeriodRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findByIdAndUser(periodId: string, userId: string): Promise<Period | null> {
    const manager = this.txManager.getManager();
    const entity = await manager.findOne(PeriodEntity, {
      where: { id: periodId, userId },
    });
    return entity ? PeriodMapper.toDomain(entity) : null;
  }

  async findByUserAndName(userId: string, name: string): Promise<Period | null> {
    const manager = this.txManager.getManager();
    const entity = await manager.findOne(PeriodEntity, {
      where: { userId, name },
    });
    return entity ? PeriodMapper.toDomain(entity) : null;
  }

  async findLatestPriorByName(userId: string, targetMonthName: string): Promise<Period | null> {
    const manager = this.txManager.getManager();
    const entity = await manager
      .createQueryBuilder(PeriodEntity, 'period')
      .where('period.userId = :userId', { userId })
      .andWhere('period.name < :targetMonth', { targetMonth: targetMonthName })
      .orderBy('period.name', 'DESC')
      .getOne();
    return entity ? PeriodMapper.toDomain(entity) : null;
  }

  async findLatestBeforeStartDate(userId: string, startDate: string): Promise<Period | null> {
    const manager = this.txManager.getManager();
    const entity = await manager.findOne(PeriodEntity, {
      where: { userId, endDate: LessThan(startDate) },
      order: { endDate: 'DESC' },
    });
    return entity ? PeriodMapper.toDomain(entity) : null;
  }

  async findAllByUserOrdered(userId: string): Promise<Period[]> {
    const manager = this.txManager.getManager();
    const entities = await manager.find(PeriodEntity, {
      where: { userId },
      order: { startDate: 'ASC' },
    });
    return entities.map((e) => PeriodMapper.toDomain(e));
  }

  async save(period: Period): Promise<Period> {
    const manager = this.txManager.getManager();
    const entity = PeriodMapper.toPersistence(period);
    const saved = await manager.save(PeriodEntity, entity);
    return PeriodMapper.toDomain(saved);
  }

  async saveMany(periods: Period[]): Promise<Period[]> {
    if (periods.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const entities = periods.map((p) => PeriodMapper.toPersistence(p));
    const saved = await manager.save(PeriodEntity, entities);
    const list = Array.isArray(saved) ? saved : [saved];
    return list.map((e) => PeriodMapper.toDomain(e));
  }
}
