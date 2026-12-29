import { Injectable } from '@nestjs/common';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import { Currency, UserCurrencyRate } from '../../../domain/models/currency.model';
import { CurrencyRepository } from '../../../domain/repositories/currency.repository';
import { CurrencyEntity } from '../entities/currency.entity';
import { UserCurrencyRateEntity } from '../entities/user-currency-rate.entity';
import { toDomainCurrency, toDomainUserCurrencyRate } from '../mappers/currency.mapper';

@Injectable()
export class TypeOrmCurrencyRepository extends CurrencyRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findById(id: string): Promise<Currency | null> {
    const entity = await this.txManager.getManager().findOne(CurrencyEntity, { where: { id } });
    return entity ? toDomainCurrency(entity) : null;
  }

  async findByCode(code: string): Promise<Currency | null> {
    const entity = await this.txManager.getManager().findOne(CurrencyEntity, { where: { code } });
    return entity ? toDomainCurrency(entity) : null;
  }

  async findGlobalDefault(): Promise<Currency | null> {
    const entity = await this.txManager
      .getManager()
      .findOne(CurrencyEntity, { where: { isBase: true } });
    return entity ? toDomainCurrency(entity) : null;
  }

  async findFirst(): Promise<Currency | null> {
    const entity = await this.txManager.getManager().findOne(CurrencyEntity, { where: {} });
    return entity ? toDomainCurrency(entity) : null;
  }

  async findAllOrdered(): Promise<Currency[]> {
    const entities = await this.txManager
      .getManager()
      .find(CurrencyEntity, { order: { code: 'ASC' } });
    return entities.map(toDomainCurrency);
  }

  async createAndSave(data: Omit<Currency, 'id'>): Promise<Currency> {
    const manager = this.txManager.getManager();
    const created = manager.create(CurrencyEntity, data);
    const saved = await manager.save(CurrencyEntity, created);
    return toDomainCurrency(saved);
  }

  async saveCurrency(currency: Currency): Promise<Currency> {
    const manager = this.txManager.getManager();
    const saved = await manager.save(CurrencyEntity, currency);
    return toDomainCurrency(saved);
  }

  async findRatesByUser(userId: string): Promise<UserCurrencyRate[]> {
    const entities = await this.txManager
      .getManager()
      .find(UserCurrencyRateEntity, { where: { userId } });
    return entities.map(toDomainUserCurrencyRate);
  }

  async findRateByUserAndCurrency(
    userId: string,
    currencyId: string,
  ): Promise<UserCurrencyRate | null> {
    const entity = await this.txManager
      .getManager()
      .findOne(UserCurrencyRateEntity, { where: { userId, currencyId } });
    return entity ? toDomainUserCurrencyRate(entity) : null;
  }

  async upsertUserRate(
    userId: string,
    currencyId: string,
    rateToBase: number,
  ): Promise<UserCurrencyRate> {
    const manager = this.txManager.getManager();
    const existing = await manager.findOne(UserCurrencyRateEntity, {
      where: { userId, currencyId },
    });

    if (existing) {
      existing.rateToBase = rateToBase;
      const saved = await manager.save(UserCurrencyRateEntity, existing);
      return toDomainUserCurrencyRate(saved);
    }

    const created = manager.create(UserCurrencyRateEntity, {
      userId,
      currencyId,
      rateToBase,
    });
    const saved = await manager.save(UserCurrencyRateEntity, created);
    return toDomainUserCurrencyRate(saved);
  }

  async findUserBaseCurrencyId(userId: string): Promise<string | null> {
    const row = await this.txManager
      .getManager()
      .createQueryBuilder()
      .select('u.base_currency_id', 'baseCurrencyId')
      .from('users', 'u')
      .where('u.id = :userId', { userId })
      .getRawOne<{ baseCurrencyId: string | null }>();

    return row?.baseCurrencyId ?? null;
  }
}
