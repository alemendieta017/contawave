import { Account, JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';

describe('ledger.model', () => {
  describe('Account', () => {
    it('constructs with default flags and nullable fields', () => {
      const acc = new Account('acc-1', 'user-1', 'Banco', 'ASSET', 'cur-pyg');
      expect(acc.status).toBe('ACTIVE');
      expect(acc.isCashOrBank).toBe(false);
      expect(acc.isControlAccount).toBe(false);
      expect(acc.controlType).toBeNull();
    });
  });

  describe('JournalEntry', () => {
    it('defaults rateAtDate to 1.0 when omitted', () => {
      const entry = new JournalEntry('je-1', 'acc-1', 'DEBIT', 100, 100);
      expect(entry.rateAtDate).toBe(1.0);
    });
  });

  describe('Transaction double-entry checks', () => {
    it('defaults originModule to MANUAL and originEntityId to null', () => {
      const tx = new Transaction(undefined, 'user-1', '2026-08-15', 'Compra', [
        new JournalEntry(undefined, 'acc-1', 'DEBIT', 100, 100),
        new JournalEntry(undefined, 'acc-2', 'CREDIT', 100, 100),
      ]);
      expect(tx.originModule).toBe('MANUAL');
      expect(tx.originEntityId).toBeNull();
      expect(tx.isBalanced()).toBe(true);
      expect(tx.getDiscrepancy()).toBe(0);
    });

    it('returns true for balanced multi-line compound entries', () => {
      const tx = new Transaction('tx-1', 'user-1', '2026-08-15', 'Factura mixta', [
        new JournalEntry(undefined, 'acc-exp1', 'DEBIT', 60, 60),
        new JournalEntry(undefined, 'acc-exp2', 'DEBIT', 40, 40),
        new JournalEntry(undefined, 'acc-cash', 'CREDIT', 75, 75),
        new JournalEntry(undefined, 'acc-bank', 'CREDIT', 25, 25),
      ]);

      expect(tx.isBalanced()).toBe(true);
      expect(tx.getDiscrepancy()).toBe(0);
    });

    it('tolerates floating-point rounding below 0.0001', () => {
      const tx = new Transaction('tx-2', 'user-1', '2026-08-15', 'Multi-currency', [
        new JournalEntry(undefined, 'acc-1', 'DEBIT', 10, 100.00004),
        new JournalEntry(undefined, 'acc-2', 'CREDIT', 100, 100),
      ]);

      expect(tx.isBalanced()).toBe(true);
      expect(tx.getDiscrepancy()).toBeLessThan(0.0001);
    });

    it('flags transactions unbalanced by >= 0.0001 and reports positive discrepancy', () => {
      const debitHeavy = new Transaction('tx-3', 'user-1', '2026-08-15', 'Unbalanced debit', [
        new JournalEntry(undefined, 'acc-1', 'DEBIT', 150, 150),
        new JournalEntry(undefined, 'acc-2', 'CREDIT', 100, 100),
      ]);
      expect(debitHeavy.isBalanced()).toBe(false);
      expect(debitHeavy.getDiscrepancy()).toBe(50);

      const creditHeavy = new Transaction('tx-4', 'user-1', '2026-08-15', 'Unbalanced credit', [
        new JournalEntry(undefined, 'acc-1', 'DEBIT', 100, 100),
        new JournalEntry(undefined, 'acc-2', 'CREDIT', 100.0002, 100.0002),
      ]);
      expect(creditHeavy.isBalanced()).toBe(false);
      expect(creditHeavy.getDiscrepancy()).toBeCloseTo(0.0002, 6);
    });
  });
});
