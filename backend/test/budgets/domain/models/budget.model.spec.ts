import { CashFlowDirection, FlowIntention } from '@sistema-contable/shared';
import {
  Budget,
  BudgetEnvelope,
  BudgetItem,
  BudgetReassignment,
} from '@/budgets/domain/models/budget.model';

describe('Budget Domain Models', () => {
  describe('Budget', () => {
    it('detects whether spending exceeds the budget limit', () => {
      const budget = new Budget('b-1', 'user-1', 'acc-1', 1000, '2026-06');

      expect(budget.isExceeded(999.99)).toBe(false);
      expect(budget.isExceeded(1000)).toBe(false);
      expect(budget.isExceeded(1000.01)).toBe(true);
    });

    it('computes spent percentage rounded to 2 decimal places', () => {
      const budget = new Budget('b-1', 'user-1', 'acc-1', 300, '2026-06');

      expect(budget.getSpentPercentage(0)).toBe(0);
      expect(budget.getSpentPercentage(100)).toBeCloseTo(33.33, 5);
      expect(budget.getSpentPercentage(200)).toBeCloseTo(66.67, 5);
      expect(budget.getSpentPercentage(450)).toBe(150);
    });

    it('returns 0 percentage when limit is zero or negative', () => {
      const zeroBudget = new Budget(undefined, 'user-1', 'acc-1', 0, '2026-06');
      const negativeBudget = new Budget(undefined, 'user-1', 'acc-1', -500, '2026-06');

      expect(zeroBudget.getSpentPercentage(250)).toBe(0);
      expect(negativeBudget.getSpentPercentage(250)).toBe(0);
    });
  });

  describe('BudgetItem', () => {
    it('initializes optional sub-row and flow metadata to null by default', () => {
      const item = new BudgetItem('bi-1', 'b-1', 'acc-1', 2500);

      expect(item.id).toBe('bi-1');
      expect(item.budgetId).toBe('b-1');
      expect(item.accountId).toBe('acc-1');
      expect(item.amount).toBe(2500);
      expect(item.subRowId).toBeNull();
      expect(item.subRowLabel).toBeNull();
      expect(item.cashFlowDirection).toBeNull();
      expect(item.flowIntention).toBeNull();
    });

    it('preserves explicit sub-row and cash flow attributes', () => {
      const item = new BudgetItem(
        'bi-2',
        'b-1',
        'acc-liab',
        8000,
        'sub-1',
        'Cuota Préstamo',
        CashFlowDirection.EGRESO_EFECTIVO,
        FlowIntention.PAY,
      );

      expect(item.subRowId).toBe('sub-1');
      expect(item.subRowLabel).toBe('Cuota Préstamo');
      expect(item.cashFlowDirection).toBe(CashFlowDirection.EGRESO_EFECTIVO);
      expect(item.flowIntention).toBe(FlowIntention.PAY);
    });
  });

  describe('BudgetEnvelope', () => {
    it('defaults items to an empty array and stores provided items', () => {
      const emptyEnvelope = new BudgetEnvelope(undefined, 'user-1', 'p-1', 'Junio 2026');
      expect(emptyEnvelope.items).toEqual([]);

      const item = new BudgetItem('bi-1', 'b-1', 'acc-1', 500);
      const envelope = new BudgetEnvelope('b-1', 'user-1', 'p-1', 'Junio 2026', [item]);
      expect(envelope.items).toHaveLength(1);
      expect(envelope.items[0]).toBe(item);
    });
  });

  describe('BudgetReassignment', () => {
    it('defaults reason to null and leaves createdAt optional', () => {
      const reassignment = new BudgetReassignment(
        undefined,
        'user-1',
        'p-1',
        'acc-src',
        'acc-dst',
        1200,
      );

      expect(reassignment.reason).toBeNull();
      expect(reassignment.createdAt).toBeUndefined();
      expect(reassignment.amount).toBe(1200);
    });
  });
});
