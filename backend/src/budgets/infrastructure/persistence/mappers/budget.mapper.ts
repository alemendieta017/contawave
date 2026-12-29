import {
  BudgetEnvelope,
  BudgetItem,
  BudgetReassignment,
  LegacyBudgetRecord,
} from '../../../domain/models/budget.model';
import { BudgetItemEntity } from '../entities/budget-item.entity';
import { BudgetReassignmentEntity } from '../entities/budget-reassignment.entity';
import { BudgetEntity } from '../entities/budget.entity';

export class BudgetMapper {
  static itemToDomain(entity: BudgetItemEntity): BudgetItem {
    return new BudgetItem(
      entity.id,
      entity.budgetId,
      entity.accountId,
      Number(entity.amount),
      entity.subRowId ?? null,
      entity.subRowLabel ?? null,
      entity.cashFlowDirection ?? null,
      entity.flowIntention ?? null,
    );
  }

  static itemToPersistence(domain: BudgetItem): BudgetItemEntity {
    const entity = new BudgetItemEntity();
    if (domain.id !== undefined) {
      entity.id = domain.id;
    }
    entity.budgetId = domain.budgetId;
    entity.accountId = domain.accountId;
    entity.amount = Number(domain.amount);
    entity.subRowId = domain.subRowId ?? null;
    entity.subRowLabel = domain.subRowLabel ?? null;
    entity.cashFlowDirection = domain.cashFlowDirection ?? null;
    entity.flowIntention = domain.flowIntention ?? null;
    return entity;
  }

  static envelopeToDomain(entity: BudgetEntity, includeItems = false): BudgetEnvelope {
    const items =
      includeItems && Array.isArray(entity.items)
        ? entity.items.map((item) => BudgetMapper.itemToDomain(item))
        : [];
    return new BudgetEnvelope(entity.id, entity.userId, entity.periodId, entity.name, items);
  }

  static envelopeToPersistence(domain: BudgetEnvelope): BudgetEntity {
    const entity = new BudgetEntity();
    if (domain.id !== undefined) {
      entity.id = domain.id;
    }
    entity.userId = domain.userId;
    entity.periodId = domain.periodId;
    entity.name = domain.name;
    return entity;
  }

  static reassignmentToDomain(entity: BudgetReassignmentEntity): BudgetReassignment {
    return new BudgetReassignment(
      entity.id,
      entity.userId ?? null,
      entity.periodId,
      entity.sourceAccountId,
      entity.targetAccountId,
      Number(entity.amount),
      entity.reason ?? null,
      entity.createdAt,
    );
  }

  static reassignmentToPersistence(domain: BudgetReassignment): BudgetReassignmentEntity {
    const entity = new BudgetReassignmentEntity();
    if (domain.id !== undefined) {
      entity.id = domain.id;
    }
    entity.userId = domain.userId ?? null;
    entity.periodId = domain.periodId;
    entity.sourceAccountId = domain.sourceAccountId;
    entity.targetAccountId = domain.targetAccountId;
    entity.amount = Number(domain.amount);
    entity.reason = domain.reason ?? null;
    return entity;
  }

  static toLegacyRecord(entity: BudgetEntity): LegacyBudgetRecord {
    return {
      id: entity.id,
      userId: entity.userId,
      accountId: entity.accountId ?? '',
      accountName: entity.account?.name ?? 'Category',
      limit: Number(entity.limit ?? 0),
      period: entity.period ?? '',
      periodId: entity.periodId,
      name: entity.name,
    };
  }
}
