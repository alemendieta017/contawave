import { AccountPeriodBalance, Period } from '../../../domain/models/period.model';
import { AccountPeriodBalanceEntity } from '../entities/account-period-balance.entity';
import { PeriodEntity } from '../entities/period.entity';

export class PeriodMapper {
  static toDomain(entity: PeriodEntity): Period {
    return new Period(
      entity.id,
      entity.userId,
      entity.name,
      entity.startDate,
      entity.endDate,
      entity.status,
    );
  }

  static toPersistence(domain: Period): PeriodEntity {
    const entity = new PeriodEntity();
    if (domain.id !== undefined) {
      entity.id = domain.id;
    }
    entity.userId = domain.userId;
    entity.name = domain.name;
    entity.startDate = domain.startDate;
    entity.endDate = domain.endDate;
    entity.status = domain.status;
    return entity;
  }

  static balanceToDomain(entity: AccountPeriodBalanceEntity): AccountPeriodBalance {
    return new AccountPeriodBalance(
      entity.id,
      entity.accountId,
      entity.periodId,
      Number(entity.openingBalance),
      Number(entity.totalDebits),
      Number(entity.totalCredits),
      Number(entity.closingBalance),
      entity.lastUpdated,
    );
  }

  static balanceToPersistence(domain: AccountPeriodBalance): AccountPeriodBalanceEntity {
    const entity = new AccountPeriodBalanceEntity();
    if (domain.id !== undefined) {
      entity.id = domain.id;
    }
    entity.accountId = domain.accountId;
    entity.periodId = domain.periodId;
    entity.openingBalance = Number(domain.openingBalance);
    entity.totalDebits = Number(domain.totalDebits);
    entity.totalCredits = Number(domain.totalCredits);
    entity.closingBalance = Number(domain.closingBalance);
    return entity;
  }
}
