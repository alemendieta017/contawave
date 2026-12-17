import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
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

  private computeDefaultRateToBase(currency: CurrencyEntity, baseCurrency: CurrencyEntity): number {
    if (currency.id === baseCurrency.id) {
      return 1;
    }

    const baseRateToUsd = Number(baseCurrency.defaultRateToUsd);
    const targetRateToUsd = Number(currency.defaultRateToUsd);

    if (
      Number.isFinite(baseRateToUsd) &&
      baseRateToUsd > 0 &&
      Number.isFinite(targetRateToUsd) &&
      targetRateToUsd > 0
    ) {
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
    const user = em
      ? await em.findOne(UserEntity, { where: { id: userId } })
      : await this.userRepository.findOne({ where: { id: userId } });

    if (user?.baseCurrencyId) {
      const userBase = em
        ? await em.findOne(CurrencyEntity, { where: { id: user.baseCurrencyId } })
        : await this.currencyRepository.findOne({ where: { id: user.baseCurrencyId } });
      if (userBase) {
        return userBase;
      }
    }

    const globalDefault = em
      ? await em.findOne(CurrencyEntity, { where: { isBase: true } })
      : await this.currencyRepository.findOne({ where: { isBase: true } });
    if (globalDefault) {
      return globalDefault;
    }

    const firstCurrency = em
      ? await em.findOne(CurrencyEntity, { where: {} })
      : await this.currencyRepository.findOne({ where: {} });
    if (firstCurrency) {
      return firstCurrency;
    }

    throw new InternalServerErrorException(
      'Base currency is not configured. Please initialize currencies.',
    );
  }

  async getCurrenciesForUser(userId: string, em?: EntityManager): Promise<CurrencySummary[]> {
    const baseCurrency = await this.getUserBaseCurrency(userId, em);

    const currencies = em
      ? await em.find(CurrencyEntity, { order: { code: 'ASC' } })
      : await this.currencyRepository.find({ order: { code: 'ASC' } });

    const overrides = em
      ? await em.find(UserCurrencyRateEntity, { where: { userId } })
      : await this.userCurrencyRateRepository.find({ where: { userId } });

    const overrideByCurrencyId = new Map<string, UserCurrencyRateEntity>();
    for (const override of overrides) {
      overrideByCurrencyId.set(override.currencyId, override);
    }

    return currencies.map((currency) => {
      const isBase = currency.id === baseCurrency.id;
      let rateToBase = 1;

      if (!isBase) {
        const override = overrideByCurrencyId.get(currency.id);
        const overrideRate = override ? Number(override.rateToBase) : NaN;
        if (Number.isFinite(overrideRate) && overrideRate > 0) {
          rateToBase = overrideRate;
        } else {
          rateToBase = this.computeDefaultRateToBase(currency, baseCurrency);
        }
      }

      return this.toSummary(currency, baseCurrency.id, rateToBase);
    });
  }

  async getRateToBase(userId: string, currencyId: string, em?: EntityManager): Promise<number> {
    const baseCurrency = await this.getUserBaseCurrency(userId, em);
    if (currencyId === baseCurrency.id) {
      return 1;
    }

    const override = em
      ? await em.findOne(UserCurrencyRateEntity, { where: { userId, currencyId } })
      : await this.userCurrencyRateRepository.findOne({ where: { userId, currencyId } });

    if (override) {
      const overrideRate = Number(override.rateToBase);
      if (Number.isFinite(overrideRate) && overrideRate > 0) {
        return overrideRate;
      }
    }

    const currency = em
      ? await em.findOne(CurrencyEntity, { where: { id: currencyId } })
      : await this.currencyRepository.findOne({ where: { id: currencyId } });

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
    if (typeof rateToBase !== 'number' || !Number.isFinite(rateToBase) || rateToBase <= 0) {
      throw new BadRequestException('La tasa de cambio debe ser mayor a 0');
    }

    const currency = await this.currencyRepository.findOne({ where: { id: currencyId } });
    if (!currency) {
      throw new NotFoundException(`Currency with ID ${currencyId} not found`);
    }

    const baseCurrency = await this.getUserBaseCurrency(userId);
    if (currency.id === baseCurrency.id && rateToBase !== 1) {
      throw new BadRequestException(
        'No se puede modificar la tasa de cambio de la moneda principal (debe ser 1)',
      );
    }

    const existing = await this.userCurrencyRateRepository.findOne({
      where: { userId, currencyId },
    });

    const normalizedRate = currency.id === baseCurrency.id ? 1 : rateToBase;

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
