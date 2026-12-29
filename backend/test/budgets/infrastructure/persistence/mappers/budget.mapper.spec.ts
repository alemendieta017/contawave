import { CashFlowDirection, FlowIntention } from '@sistema-contable/shared';
import {
  BudgetEnvelope,
  BudgetItem,
  BudgetReassignment,
} from '@/budgets/domain/models/budget.model';
import { BudgetItemEntity } from '@/budgets/infrastructure/persistence/entities/budget-item.entity';
import { BudgetReassignmentEntity } from '@/budgets/infrastructure/persistence/entities/budget-reassignment.entity';
import { BudgetEntity } from '@/budgets/infrastructure/persistence/entities/budget.entity';
import { BudgetMapper } from '@/budgets/infrastructure/persistence/mappers/budget.mapper';

describe('BudgetMapper', () => {
  describe('itemToDomain & itemToPersistence', () => {
    it('maps BudgetItemEntity to domain converting amount to number and preserving nulls', () => {
      const entity = new BudgetItemEntity();
      entity.id = 'bi-1';
      entity.budgetId = 'b-1';
      entity.accountId = 'acc-1';
      entity.amount = '1500.75' as unknown as number;
      entity.subRowId = null;
      entity.subRowLabel = null;
      entity.cashFlowDirection = null;
      entity.flowIntention = null;

      const domain = BudgetMapper.itemToDomain(entity);

      expect(domain).toBeInstanceOf(BudgetItem);
      expect(domain.id).toBe('bi-1');
      expect(domain.budgetId).toBe('b-1');
      expect(domain.accountId).toBe('acc-1');
      expect(domain.amount).toBe(1500.75);
      expect(domain.subRowId).toBeNull();
      expect(domain.subRowLabel).toBeNull();
      expect(domain.cashFlowDirection).toBeNull();
      expect(domain.flowIntention).toBeNull();
    });

    it('maps BudgetItemEntity with sub-row and flow metadata', () => {
      const entity = new BudgetItemEntity();
      entity.id = 'bi-2';
      entity.budgetId = 'b-1';
      entity.accountId = 'acc-2';
      entity.amount = 3000;
      entity.subRowId = 'sub-1';
      entity.subRowLabel = 'Inversión FCI';
      entity.cashFlowDirection = CashFlowDirection.EGRESO_EFECTIVO;
      entity.flowIntention = FlowIntention.INVEST;

      const domain = BudgetMapper.itemToDomain(entity);

      expect(domain.subRowId).toBe('sub-1');
      expect(domain.subRowLabel).toBe('Inversión FCI');
      expect(domain.cashFlowDirection).toBe(CashFlowDirection.EGRESO_EFECTIVO);
      expect(domain.flowIntention).toBe(FlowIntention.INVEST);
    });

    it('maps BudgetItem domain model to BudgetItemEntity omitting id when undefined', () => {
      const newItem = new BudgetItem(
        undefined,
        'b-1',
        'acc-1',
        4200,
        'sub-1',
        'Extra',
        CashFlowDirection.INGRESO_EFECTIVO,
        FlowIntention.RECEIVE,
      );

      const entity = BudgetMapper.itemToPersistence(newItem);

      expect(entity).toBeInstanceOf(BudgetItemEntity);
      expect(entity.id).toBeUndefined();
      expect(entity.budgetId).toBe('b-1');
      expect(entity.accountId).toBe('acc-1');
      expect(entity.amount).toBe(4200);
      expect(entity.subRowId).toBe('sub-1');
      expect(entity.subRowLabel).toBe('Extra');
      expect(entity.cashFlowDirection).toBe(CashFlowDirection.INGRESO_EFECTIVO);
      expect(entity.flowIntention).toBe(FlowIntention.RECEIVE);

      const existingItem = new BudgetItem('bi-99', 'b-1', 'acc-1', 100);
      const existingEntity = BudgetMapper.itemToPersistence(existingItem);
      expect(existingEntity.id).toBe('bi-99');
    });
  });

  describe('envelopeToDomain & envelopeToPersistence', () => {
    it('maps BudgetEntity excluding items by default and including mapped items when requested', () => {
      const itemEntity = new BudgetItemEntity();
      itemEntity.id = 'bi-1';
      itemEntity.budgetId = 'b-1';
      itemEntity.accountId = 'acc-1';
      itemEntity.amount = 1000;

      const entity = new BudgetEntity();
      entity.id = 'b-1';
      entity.userId = 'user-1';
      entity.periodId = 'p-1';
      entity.name = 'Junio 2026';
      entity.items = [itemEntity];

      const withoutItems = BudgetMapper.envelopeToDomain(entity, false);
      expect(withoutItems).toBeInstanceOf(BudgetEnvelope);
      expect(withoutItems.items).toEqual([]);

      const withItems = BudgetMapper.envelopeToDomain(entity, true);
      expect(withItems.items).toHaveLength(1);
      expect(withItems.items[0]).toBeInstanceOf(BudgetItem);
      expect(withItems.items[0].amount).toBe(1000);
    });

    it('maps BudgetEnvelope to BudgetEntity preserving id only when defined', () => {
      const fresh = new BudgetEnvelope(undefined, 'user-1', 'p-1', 'Julio 2026');
      const freshEntity = BudgetMapper.envelopeToPersistence(fresh);
      expect(freshEntity).toBeInstanceOf(BudgetEntity);
      expect(freshEntity.id).toBeUndefined();
      expect(freshEntity.name).toBe('Julio 2026');

      const existing = new BudgetEnvelope('b-2', 'user-1', 'p-2', 'Agosto 2026');
      const existingEntity = BudgetMapper.envelopeToPersistence(existing);
      expect(existingEntity.id).toBe('b-2');
    });
  });

  describe('reassignmentToDomain & reassignmentToPersistence', () => {
    it('maps BudgetReassignmentEntity to domain and back', () => {
      const createdAt = new Date('2026-06-10T12:00:00Z');
      const entity = new BudgetReassignmentEntity();
      entity.id = 'r-1';
      entity.userId = 'user-1';
      entity.periodId = 'p-1';
      entity.sourceAccountId = 'acc-src';
      entity.targetAccountId = 'acc-dst';
      entity.amount = '750.5' as unknown as number;
      entity.reason = 'Rebalanceo';
      entity.createdAt = createdAt;

      const domain = BudgetMapper.reassignmentToDomain(entity);
      expect(domain).toBeInstanceOf(BudgetReassignment);
      expect(domain.amount).toBe(750.5);
      expect(domain.reason).toBe('Rebalanceo');
      expect(domain.createdAt).toBe(createdAt);

      const persisted = BudgetMapper.reassignmentToPersistence(
        new BudgetReassignment(undefined, null, 'p-1', 'acc-src', 'acc-dst', 300),
      );
      expect(persisted).toBeInstanceOf(BudgetReassignmentEntity);
      expect(persisted.id).toBeUndefined();
      expect(persisted.userId).toBeNull();
      expect(persisted.reason).toBeNull();
      expect(persisted.amount).toBe(300);
    });
  });

  describe('toLegacyRecord', () => {
    it('maps populated and missing optional legacy fields safely', () => {
      const fullEntity = new BudgetEntity();
      fullEntity.id = 'b-leg-1';
      fullEntity.userId = 'user-1';
      fullEntity.periodId = 'p-1';
      fullEntity.name = 'Junio 2026';
      fullEntity.accountId = 'acc-1';
      fullEntity.account = { name: 'Supermercado' } as BudgetEntity['account'];
      fullEntity.limit = '2500.50' as unknown as number;
      fullEntity.period = '2026-06';

      expect(BudgetMapper.toLegacyRecord(fullEntity)).toEqual({
        id: 'b-leg-1',
        userId: 'user-1',
        accountId: 'acc-1',
        accountName: 'Supermercado',
        limit: 2500.5,
        period: '2026-06',
        periodId: 'p-1',
        name: 'Junio 2026',
      });

      const minimalEntity = new BudgetEntity();
      minimalEntity.id = 'b-leg-2';
      minimalEntity.userId = 'user-1';
      minimalEntity.periodId = 'p-2';
      minimalEntity.name = 'Julio 2026';

      expect(BudgetMapper.toLegacyRecord(minimalEntity)).toEqual({
        id: 'b-leg-2',
        userId: 'user-1',
        accountId: '',
        accountName: 'Category',
        limit: 0,
        period: '',
        periodId: 'p-2',
        name: 'Julio 2026',
      });
    });
  });
});
