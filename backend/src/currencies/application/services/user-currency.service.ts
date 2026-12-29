import { Injectable } from '@nestjs/common';
import { CurrencySummary, SupportedCurrencyCode } from '@sistema-contable/shared';
import {
  DomainInternalException,
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { Currency, UserCurrencyRate } from '../../domain/models/currency.model';
import { CurrencyRepository } from '../../domain/repositories/currency.repository';

@Injectable()
export class UserCurrencyService {
  constructor(private readonly currencyRepository: CurrencyRepository) {}

  private parsePositiveRate(value: unknown): number | null {
    const num = Number(value);
    return Number.isFinite(num) && num > 0 ? num : null;
  }

  private computeDefaultRateToBase(currency: Currency, baseCurrency: Currency): number {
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
    currency: Currency,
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

  async getUserBaseCurrency(userId: string): Promise<Currency> {
    const userBaseCurrencyId = await this.currencyRepository.findUserBaseCurrencyId(userId);

    if (userBaseCurrencyId) {
      const userBase = await this.currencyRepository.findById(userBaseCurrencyId);
      if (userBase) {
        return userBase;
      }
    }

    const globalDefault = await this.currencyRepository.findGlobalDefault();
    if (globalDefault) {
      return globalDefault;
    }

    const firstCurrency = await this.currencyRepository.findFirst();
    if (firstCurrency) {
      return firstCurrency;
    }

    throw new DomainInternalException(
      'Base currency is not configured. Please initialize currencies.',
    );
  }

  async getCurrenciesForUser(userId: string): Promise<CurrencySummary[]> {
    const baseCurrency = await this.getUserBaseCurrency(userId);
    const currencies = await this.currencyRepository.findAllOrdered();
    const overrides = await this.currencyRepository.findRatesByUser(userId);

    const overrideByCurrencyId = new Map<string, UserCurrencyRate>();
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

  async getRateToBase(userId: string, currencyId: string): Promise<number> {
    const baseCurrency = await this.getUserBaseCurrency(userId);
    if (currencyId === baseCurrency.id) {
      return 1;
    }

    const override = await this.currencyRepository.findRateByUserAndCurrency(userId, currencyId);
    const overrideRate = this.parsePositiveRate(override?.rateToBase);
    if (overrideRate !== null) {
      return overrideRate;
    }

    const currency = await this.currencyRepository.findById(currencyId);
    if (!currency) {
      return 1;
    }

    return this.computeDefaultRateToBase(currency, baseCurrency);
  }

  async getRateMapForUser(userId: string): Promise<Map<string, number>> {
    const currencies = await this.getCurrenciesForUser(userId);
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
      throw new DomainValidationException('La tasa de cambio debe ser mayor a 0');
    }

    const currency = await this.currencyRepository.findById(currencyId);
    if (!currency) {
      throw new EntityNotFoundException(`Currency with ID ${currencyId} not found`);
    }

    const baseCurrency = await this.getUserBaseCurrency(userId);
    if (currency.id === baseCurrency.id && validRate !== 1) {
      throw new DomainValidationException(
        'No se puede modificar la tasa de cambio de la moneda principal (debe ser 1)',
      );
    }

    const normalizedRate = currency.id === baseCurrency.id ? 1 : validRate;
    await this.currencyRepository.upsertUserRate(userId, currencyId, normalizedRate);

    return this.toSummary(currency, baseCurrency.id, normalizedRate);
  }
}
