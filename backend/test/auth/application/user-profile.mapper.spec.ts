import { mapUserToProfile, UserProfileMapper } from '@/auth/application/user-profile.mapper';
import { User } from '@/auth/domain/user.model';
import { Currency } from '@/currencies/domain/currency.model';

describe('UserProfileMapper', () => {
  const pyg: Currency = {
    id: 'cur-pyg',
    code: 'PYG',
    name: 'Guaraní',
    symbol: '₲',
    rateToBase: 1,
    defaultRateToUsd: 7500,
    isBase: true,
    decimalPlaces: 0,
  };

  const usd: Currency = {
    id: 'cur-usd',
    code: 'USD',
    name: 'US Dollar',
    symbol: '$',
    rateToBase: 7500,
    defaultRateToUsd: 1,
    isBase: false,
    decimalPlaces: 2,
  };

  const baseUser: User = {
    id: 'user-1',
    fullName: 'Ada Lovelace',
    email: 'ada@contawave.dev',
    passwordHash: 'bcrypt-hash',
    googleId: null,
    avatarUrl: 'https://example.com/avatar.png',
    isOnboarded: true,
    baseCurrencyId: 'cur-pyg',
    baseCurrency: pyg,
    isActive: true,
    createdAt: new Date('2026-03-10T15:30:00.000Z'),
    updatedAt: new Date('2026-03-11T15:30:00.000Z'),
  };

  it('maps full user with embedded baseCurrency to UserProfile', () => {
    const profile = mapUserToProfile(baseUser);

    expect(profile).toEqual({
      id: 'user-1',
      fullName: 'Ada Lovelace',
      email: 'ada@contawave.dev',
      avatarUrl: 'https://example.com/avatar.png',
      isOnboarded: true,
      hasPassword: true,
      baseCurrencyId: 'cur-pyg',
      baseCurrency: {
        id: 'cur-pyg',
        code: 'PYG',
        name: 'Guaraní',
        symbol: '₲',
        decimalPlaces: 0,
        isBase: true,
        rateToBase: 1,
      },
      createdAt: '2026-03-10T15:30:00.000Z',
    });
  });

  it('uses baseCurrencyOverride when provided', () => {
    const mapper = new UserProfileMapper();
    const profile = mapper.toProfile(baseUser, usd);

    expect(profile.baseCurrencyId).toBe('cur-usd');
    expect(profile.baseCurrency).toEqual({
      id: 'cur-usd',
      code: 'USD',
      name: 'US Dollar',
      symbol: '$',
      decimalPlaces: 2,
      isBase: true,
      rateToBase: 1,
    });
  });

  it('maps OAuth user without password or baseCurrency and preserves string createdAt', () => {
    const oauthUser: User = {
      ...baseUser,
      passwordHash: null,
      googleId: 'google-123',
      avatarUrl: null,
      isOnboarded: false,
      baseCurrencyId: null,
      baseCurrency: null,
      createdAt: '2026-04-01T00:00:00.000Z' as unknown as Date,
    };

    const profile = mapUserToProfile(oauthUser);

    expect(profile.hasPassword).toBe(false);
    expect(profile.avatarUrl).toBeNull();
    expect(profile.isOnboarded).toBe(false);
    expect(profile.baseCurrencyId).toBeNull();
    expect(profile.baseCurrency).toBeNull();
    expect(profile.createdAt).toBe('2026-04-01T00:00:00.000Z');
  });
});
