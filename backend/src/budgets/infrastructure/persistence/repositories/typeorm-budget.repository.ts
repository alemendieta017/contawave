import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  BudgetEnvelope,
  BudgetItem,
  BudgetReassignment,
  LegacyBudgetRecord,
} from '../../../domain/models/budget.model';
import { BudgetRepository } from '../../../domain/repositories/budget.repository';
import { BudgetItemEntity } from '../entities/budget-item.entity';
import { BudgetReassignmentEntity } from '../entities/budget-reassignment.entity';
import { BudgetEntity } from '../entities/budget.entity';
import { BudgetMapper } from '../mappers/budget.mapper';

@Injectable()
export class TypeOrmBudgetRepository extends BudgetRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findByUserAndPeriodId(
    userId: string,
    periodId: string,
    options?: { includeItems?: boolean },
  ): Promise<BudgetEnvelope | null> {
    const manager = this.txManager.getManager();
    const includeItems = Boolean(options?.includeItems);
    const entity = await manager.findOne(BudgetEntity, {
      where: { userId, periodId },
      ...(includeItems ? { relations: ['items'] } : {}),
    });
    return entity ? BudgetMapper.envelopeToDomain(entity, includeItems) : null;
  }

  async findByUserAndPeriodIds(
    userId: string,
    periodIds: string[],
    options?: { includeItems?: boolean },
  ): Promise<BudgetEnvelope[]> {
    if (periodIds.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const includeItems = Boolean(options?.includeItems);

    const qb = manager
      .createQueryBuilder(BudgetEntity, 'budget')
      .where('budget.user_id = :userId', { userId })
      .andWhere('budget.period_id IN (:...periodIds)', { periodIds });

    if (includeItems) {
      qb.leftJoinAndSelect('budget.items', 'items');
    }

    const entities = await qb.getMany();
    return entities.map((entity) => BudgetMapper.envelopeToDomain(entity, includeItems));
  }

  async saveEnvelope(envelope: BudgetEnvelope): Promise<BudgetEnvelope> {
    const manager = this.txManager.getManager();
    const entity = BudgetMapper.envelopeToPersistence(envelope);
    const saved = await manager.save(BudgetEntity, entity);
    return BudgetMapper.envelopeToDomain(saved, false);
  }

  async saveEnvelopes(envelopes: BudgetEnvelope[]): Promise<BudgetEnvelope[]> {
    if (envelopes.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const entities = envelopes.map((e) => BudgetMapper.envelopeToPersistence(e));
    const saved = await manager.save(BudgetEntity, entities);
    const list = Array.isArray(saved) ? saved : [saved];
    return list.map((entity) => BudgetMapper.envelopeToDomain(entity, false));
  }

  async findItemsByBudgetId(budgetId: string): Promise<BudgetItem[]> {
    const manager = this.txManager.getManager();
    const entities = await manager.find(BudgetItemEntity, {
      where: { budgetId },
    });
    return entities.map((e) => BudgetMapper.itemToDomain(e));
  }

  async findItemsByBudgetIdsAndAccount(
    budgetIds: string[],
    accountId: string,
  ): Promise<BudgetItem[]> {
    if (budgetIds.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const entities = await manager.find(BudgetItemEntity, {
      where: { budgetId: In(budgetIds), accountId },
    });
    return entities.map((e) => BudgetMapper.itemToDomain(e));
  }

  async saveItem(item: BudgetItem): Promise<BudgetItem> {
    const manager = this.txManager.getManager();
    const entity = BudgetMapper.itemToPersistence(item);
    const saved = await manager.save(BudgetItemEntity, entity);
    return BudgetMapper.itemToDomain(saved);
  }

  async saveItems(items: BudgetItem[]): Promise<BudgetItem[]> {
    if (items.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const entities = items.map((i) => BudgetMapper.itemToPersistence(i));
    const saved = await manager.save(BudgetItemEntity, entities);
    const list = Array.isArray(saved) ? saved : [saved];
    return list.map((e) => BudgetMapper.itemToDomain(e));
  }

  async deleteItems(items: BudgetItem[]): Promise<void> {
    if (items.length === 0) {
      return;
    }
    const ids = items.map((item) => item.id).filter((id): id is string => Boolean(id));
    if (ids.length === 0) {
      return;
    }
    await this.txManager.getManager().delete(BudgetItemEntity, { id: In(ids) });
  }

  async deleteItemsByBudgetId(budgetId: string): Promise<void> {
    await this.txManager.getManager().delete(BudgetItemEntity, { budgetId });
  }

  async deleteMatrixRows(
    budgetIds: string[],
    accountId: string,
    subRowId?: string | null,
  ): Promise<number> {
    if (budgetIds.length === 0) {
      return 0;
    }

    const query = this.txManager
      .getManager()
      .createQueryBuilder()
      .delete()
      .from(BudgetItemEntity)
      .where('budget_id IN (:...budgetIds)', { budgetIds })
      .andWhere('account_id = :accountId', { accountId });

    if (subRowId !== undefined && subRowId !== null && subRowId.trim() !== '') {
      query.andWhere('sub_row_id = :subRowId', { subRowId: subRowId.trim() });
    } else {
      query.andWhere('sub_row_id IS NULL');
    }

    const result = await query.execute();
    return result.affected || 0;
  }

  async saveReassignment(reassignment: BudgetReassignment): Promise<BudgetReassignment> {
    const manager = this.txManager.getManager();
    const entity = BudgetMapper.reassignmentToPersistence(reassignment);
    const saved = await manager.save(BudgetReassignmentEntity, entity);
    return BudgetMapper.reassignmentToDomain(saved);
  }

  async findLegacyBudgetsForPeriod(userId: string, period: string): Promise<LegacyBudgetRecord[]> {
    const manager = this.txManager.getManager();
    const entities = await manager.find(BudgetEntity, {
      where: [
        { userId, period },
        { userId, period: '0000-00' },
      ],
      relations: ['account'],
    });
    return entities.map((e) => BudgetMapper.toLegacyRecord(e));
  }

  async upsertLegacyBudgetLimit(
    userId: string,
    accountId: string,
    limit: number,
    period: string,
  ): Promise<LegacyBudgetRecord> {
    const manager = this.txManager.getManager();
    const existing = await manager.findOne(BudgetEntity, {
      where: { userId, accountId, period },
    });

    if (existing) {
      existing.limit = limit;
      const saved = await manager.save(BudgetEntity, existing);
      return BudgetMapper.toLegacyRecord(saved);
    }

    const budget = manager.create(BudgetEntity, {
      userId,
      accountId,
      limit,
      period,
    });
    const saved = await manager.save(BudgetEntity, budget);
    return BudgetMapper.toLegacyRecord(saved);
  }
}
