import { AccountPeriodBalance, Period } from '@/periods/domain/models/period.model';
import { AccountPeriodBalanceEntity } from '@/periods/infrastructure/persistence/entities/account-period-balance.entity';
import { PeriodEntity } from '@/periods/infrastructure/persistence/entities/period.entity';
import { PeriodMapper } from '@/periods/infrastructure/persistence/mappers/period.mapper';

describe('PeriodMapper', () => {
  describe('Period mapping', () => {
    it('maps PeriodEntity to Period domain object', () => {
      const entity = {
        id: 'p-1',
        userId: 'user-1',
        name: '2026-08',
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
      } as PeriodEntity;

      const domain = PeriodMapper.toDomain(entity);

      expect(domain).toBeInstanceOf(Period);
      expect(domain).toEqual({
        id: 'p-1',
        userId: 'user-1',
        name: '2026-08',
        startDate: '2026-08-01',
        endDate: '2026-08-31',
        status: 'OPEN',
      });
    });

    it('maps Period domain object to PeriodEntity with and without id', () => {
      const withId = PeriodMapper.toPersistence(
        new Period('p-1', 'user-1', '2026-08', '2026-08-01', '2026-08-31', 'CLOSED'),
      );
      expect(withId).toBeInstanceOf(PeriodEntity);
      expect(withId.id).toBe('p-1');
      expect(withId.status).toBe('CLOSED');

      const withoutId = PeriodMapper.toPersistence(
        new Period(undefined, 'user-1', '2026-09', '2026-09-01', '2026-09-30', 'OPEN'),
      );
      expect(withoutId.id).toBeUndefined();
      expect(withoutId.name).toBe('2026-09');
    });
  });

  describe('AccountPeriodBalance mapping', () => {
    it('maps AccountPeriodBalanceEntity converting decimal strings to numbers', () => {
      const lastUpdated = new Date('2026-08-15T10:00:00Z');
      const entity = {
        id: 'apb-1',
        accountId: 'acc-1',
        periodId: 'p-1',
        openingBalance: '1000.5000' as unknown as number,
        totalDebits: '500.2500' as unknown as number,
        totalCredits: '200.0000' as unknown as number,
        closingBalance: '1300.7500' as unknown as number,
        lastUpdated,
      } as AccountPeriodBalanceEntity;

      const domain = PeriodMapper.balanceToDomain(entity);

      expect(domain).toBeInstanceOf(AccountPeriodBalance);
      expect(domain).toEqual({
        id: 'apb-1',
        accountId: 'acc-1',
        periodId: 'p-1',
        openingBalance: 1000.5,
        totalDebits: 500.25,
        totalCredits: 200,
        closingBalance: 1300.75,
        lastUpdated,
      });
    });

    it('maps AccountPeriodBalance domain object to persistence entity with and without id', () => {
      const persistedWithId = PeriodMapper.balanceToPersistence(
        new AccountPeriodBalance('apb-1', 'acc-1', 'p-1', 100, 50, 25, 125),
      );
      expect(persistedWithId).toBeInstanceOf(AccountPeriodBalanceEntity);
      expect(persistedWithId.id).toBe('apb-1');
      expect(persistedWithId.closingBalance).toBe(125);

      const persistedNew = PeriodMapper.balanceToPersistence(
        new AccountPeriodBalance(undefined, 'acc-1', 'p-1', 0, 10, 0, 10),
      );
      expect(persistedNew.id).toBeUndefined();
      expect(persistedNew.totalDebits).toBe(10);
    });
  });
});
