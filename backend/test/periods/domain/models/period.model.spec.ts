import {
  AccountPeriodBalance,
  Period,
  PeriodAccountType,
} from '@/periods/domain/models/period.model';

describe('period.model', () => {
  describe('Period static helpers', () => {
    it.each<[PeriodAccountType, boolean]>([
      ['ASSET', true],
      ['EXPENSE', true],
      ['LIABILITY', false],
      ['EQUITY', false],
      ['INCOME', false],
    ])('isDebitNature(%s) returns %s', (type, expected) => {
      expect(Period.isDebitNature(type)).toBe(expected);
    });

    it.each<[PeriodAccountType, boolean]>([
      ['INCOME', true],
      ['EXPENSE', true],
      ['ASSET', false],
      ['LIABILITY', false],
      ['EQUITY', false],
    ])('isTemporaryAccount(%s) returns %s', (type, expected) => {
      expect(Period.isTemporaryAccount(type)).toBe(expected);
    });
  });

  describe('AccountPeriodBalance.calculateClosing', () => {
    it.each<[PeriodAccountType, number, number, number, number]>([
      ['ASSET', 1000, 500, 200, 1300],
      ['EXPENSE', 0, 123.45678, 23.45671, 100.0001],
      ['LIABILITY', 500, 150, 400, 750],
      ['EQUITY', 2000, 100, 300, 2200],
      ['INCOME', 0, 50, 850.55555, 800.5556],
    ])(
      'computes closing balance for %s (opening=%s, debits=%s, credits=%s -> %s)',
      (type, opening, debits, credits, expected) => {
        expect(AccountPeriodBalance.calculateClosing(opening, debits, credits, type)).toBe(
          expected,
        );
      },
    );
  });
});
