export interface Currency {
  id: string;
  code: string;
  name: string;
  symbol: string;
  rateToBase: number;
  defaultRateToUsd: number;
  isBase: boolean;
  decimalPlaces: number;
}

export interface UserCurrencyRate {
  id: string;
  userId: string;
  currencyId: string;
  rateToBase: number;
  updatedAt: Date;
}
