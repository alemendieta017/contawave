import { Currency, UserCurrencyRate } from '../models/currency.model';

export abstract class CurrencyRepository {
  abstract findById(id: string): Promise<Currency | null>;
  abstract findByCode(code: string): Promise<Currency | null>;
  abstract findGlobalDefault(): Promise<Currency | null>;
  abstract findFirst(): Promise<Currency | null>;
  abstract findAllOrdered(): Promise<Currency[]>;
  abstract createAndSave(data: Omit<Currency, 'id'>): Promise<Currency>;
  abstract saveCurrency(currency: Currency): Promise<Currency>;
  abstract findRatesByUser(userId: string): Promise<UserCurrencyRate[]>;
  abstract findRateByUserAndCurrency(
    userId: string,
    currencyId: string,
  ): Promise<UserCurrencyRate | null>;
  abstract upsertUserRate(
    userId: string,
    currencyId: string,
    rateToBase: number,
  ): Promise<UserCurrencyRate>;
  abstract findUserBaseCurrencyId(userId: string): Promise<string | null>;
}
