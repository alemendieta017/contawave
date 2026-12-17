import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  EntityManager,
  EntityTarget,
  FindManyOptions,
  FindOneOptions,
  ObjectLiteral,
  Repository,
} from 'typeorm';
import { CurrencySummary, SupportedCurrencyCode } from '@sistema-contable/shared';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { UserCurrencyRateEntity } from '../../infrastructure/database/entities/user-currency-rate.entity';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';

@Injectable()
export class UserCurrencyService {
  constructor(
    @InjectRepository(CurrencyEntity)
    private readonly currencyRepository: Repository<CurrencyEntity>,
    @InjectRepository(UserCurrencyRateEntity)
    private readonly userCurrencyRateRepository: Repository<UserCurrencyRateEntity>,
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
  ) {}

  private findOne<T extends ObjectLiteral>(
    entity: EntityTarget<T>,
    fallbackRepo: Repository<T>,
    options: FindOneOptions<T>,
    em?: EntityManager,
  ): Promise<T | null> {
    return em ? em.findOne(entity, options) : fallbackRepo.findOne(options);
  }

  private findAll<T extends ObjectLiteral>(
    entity: EntityTarget<T>,
    fallbackRepo: Repository<T>,
    options: FindManyOptions<T>,
    em?: EntityManager,
  ): Promise<T[]> {
    return em ? em.find(entity, options) : fallbackRepo.find(options);
  }

  private parsePositiveRate(value: unknown): number | null {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  private computeDefaultRateToBase(currency: CurrencyEntity, baseCurrency: CurrencyEntity): number {
    if (currency.id === baseCurrency.id) {
      return 1;
    }

    const baseRateToUsd = this.parsePositiveRate(baseCurrency.defaultRateToUsd);
    const targetRateToUsd = this.parsePositiveRate(currency.defaultRateToUsd);

    if (baseRateToUsd !== null && targetRateToUsd !== null) {
      return Number((baseRateToUsd / targetRateToUsd).toFixed(6));
    }

    return 1;
  }

  private toSummary(
    currency: CurrencyEntity,
    baseCurrencyId: string,
    rateToBase: number,
  ): CurrencySummary {
    return {
      id: currency.id,
      code: currency.code as SupportedCurrencyCode,
      name: currency.name,
      symbol: currency.symbol,
      decimalPlaces: currency.decimalPlaces,
      isBase: currency.id === baseCurrencyId,
      rateToBase,
    };
  }

  async getUserBaseCurrency(userId: string, em?: EntityManager): Promise<CurrencyEntity> {
    const user = await this.findOne(UserEntity, this.userRepository, { where: { id: userId } }, em);

    if (user?.baseCurrencyId) {
      const userBase = await this.findOne(
        CurrencyEntity,
        this.currencyRepository,
        { where: { id: user.baseCurrencyId } },
        em,
      );
      if (userBase) {
        return userBase;
      }
    }

    const globalDefault = await this.findOne(
      CurrencyEntity,
      this.currencyRepository,
      { where: { isBase: true } },
      em,
    );
    if (globalDefault) {
      return globalDefault;
    }

    const firstCurrency = await this.findOne(
      CurrencyEntity,
      this.currencyRepository,
      { where: {} },
      em,
    );
    if (firstCurrency) {
      return firstCurrency;
    }

    throw new InternalServerErrorException(
      'Base currency is not configured. Please initialize currencies.',
    );
  }

  async getCurrenciesForUser(userId: string, em?: EntityManager): Promise<CurrencySummary[]> {
    const baseCurrency = await this.getUserBaseCurrency(userId, em);

    const currencies = await this.findAll(
      CurrencyEntity,
      this.currencyRepository,
      { order: { code: 'ASC' } },
      em,
    );

    const overrides = await this.findAll(
      UserCurrencyRateEntity,
      this.userCurrencyRateRepository,
      { where: { userId } },
      em,
    );

    const overrideByCurrencyId = new Map<string, UserCurrencyRateEntity>();
    for (const override of overrides) {
      overrideByCurrencyId.set(override.currencyId, override);
    }

    return currencies.map((currency) => {
      const isBase = currency.id === baseCurrency.id;
      let rateToBase = 1;

      if (!isBase) {
        const overrideRate = this.parsePositiveRate(
          overrideByCurrencyId.get(currency.id)?.rateToBase,
        );
        rateToBase = overrideRate ?? this.computeDefaultRateToBase(currency, baseCurrency);
      }

      return this.toSummary(currency, baseCurrency.id, rateToBase);
    });
  }

  async getRateToBase(userId: string, currencyId: string, em?: EntityManager): Promise<number> {
    const baseCurrency = await this.getUserBaseCurrency(userId, em);
    if (currencyId === baseCurrency.id) {
      return 1;
    }

    const override = await this.findOne(
      UserCurrencyRateEntity,
      this.userCurrencyRateRepository,
      { where: { userId, currencyId } },
      em,
    );

    const overrideRate = this.parsePositiveRate(override?.rateToBase);
    if (overrideRate !== null) {
      return overrideRate;
    }

    const currency = await this.findOne(
      CurrencyEntity,
      this.currencyRepository,
      { where: { id: currencyId } },
      em,
    );

    if (!currency) {
      return 1;
    }

    return this.computeDefaultRateToBase(currency, baseCurrency);
  }

  async getRateMapForUser(userId: string, em?: EntityManager): Promise<Map<string, number>> {
    const currencies = await this.getCurrenciesForUser(userId, em);
    const rateMap = new Map<string, number>();
    for (const currency of currencies) {
      rateMap.set(currency.id, currency.rateToBase);
    }
    return rateMap;
  }

  async upsertUserRate(
    userId: string,
    currencyId: string,
    rateToBase: number,
  ): Promise<CurrencySummary> {
    const validRate = typeof rateToBase === 'number' ? this.parsePositiveRate(rateToBase) : null;
    if (validRate === null) {
      throw new BadRequestException('La tasa de cambio debe ser mayor a 0');
    }

    const currency = await this.currencyRepository.findOne({ where: { id: currencyId } });
    if (!currency) {
      throw new NotFoundException(`Currency with ID ${currencyId} not found`);
    }

    const baseCurrency = await this.getUserBaseCurrency(userId);
    if (currency.id === baseCurrency.id && validRate !== 1) {
      throw new BadRequestException(
        'No se puede modificar la tasa de cambio de la moneda principal (debe ser 1)',
      );
    }

    const existing = await this.userCurrencyRateRepository.findOne({
      where: { userId, currencyId },
    });

    const normalizedRate = currency.id === baseCurrency.id ? 1 : validRate;

    if (existing) {
      existing.rateToBase = normalizedRate;
      await this.userCurrencyRateRepository.save(existing);
    } else {
      const created = this.userCurrencyRateRepository.create({
        userId,
        currencyId,
        rateToBase: normalizedRate,
      });
      await this.userCurrencyRateRepository.save(created);
    }

    return this.toSummary(currency, baseCurrency.id, normalizedRate);
  }
}
