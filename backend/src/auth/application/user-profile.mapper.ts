import { Injectable } from '@nestjs/common';
import { SupportedCurrencyCode, UserProfile } from '@sistema-contable/shared';
import { Currency } from '../../currencies/domain/currency.model';
import { User } from '../domain/user.model';

export function mapUserToProfile(user: User, baseCurrencyOverride?: Currency | null): UserProfile {
  const resolvedBaseCurrency = baseCurrencyOverride ?? user.baseCurrency ?? null;

  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    avatarUrl: user.avatarUrl ?? null,
    isOnboarded: Boolean(user.isOnboarded),
    hasPassword: Boolean(user.passwordHash),
    baseCurrencyId: resolvedBaseCurrency?.id ?? user.baseCurrencyId ?? null,
    baseCurrency: resolvedBaseCurrency
      ? {
          id: resolvedBaseCurrency.id,
          code: resolvedBaseCurrency.code as SupportedCurrencyCode,
          name: resolvedBaseCurrency.name,
          symbol: resolvedBaseCurrency.symbol,
          decimalPlaces: resolvedBaseCurrency.decimalPlaces,
          isBase: true,
          rateToBase: 1,
        }
      : null,
    createdAt:
      user.createdAt instanceof Date
        ? user.createdAt.toISOString()
        : (user.createdAt as unknown as string | undefined),
  };
}

@Injectable()
export class UserProfileMapper {
  toProfile(user: User, baseCurrencyOverride?: Currency | null): UserProfile {
    return mapUserToProfile(user, baseCurrencyOverride);
  }
}
