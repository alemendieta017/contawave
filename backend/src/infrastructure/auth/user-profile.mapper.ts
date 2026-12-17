import { SupportedCurrencyCode, UserProfile } from '@sistema-contable/shared';
import { UserEntity } from '../database/entities/user.entity';
import { CurrencyEntity } from '../database/entities/currency.entity';

export function mapUserEntityToProfile(
  user: UserEntity,
  baseCurrencyOverride?: CurrencyEntity | null,
): UserProfile {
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
        : (user.createdAt as string | undefined),
  };
}
