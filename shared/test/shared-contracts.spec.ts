import {
  AccountType,
  AuthErrorCode,
  CompleteOnboardingRequestSchema,
  CURRENCY_CATALOG_DEFAULTS,
  CurrencySummarySchema,
  DELETE_ACCOUNT_PHRASE,
  DeleteAccountRequestSchema,
  FACTORY_RESET_PHRASE,
  FactoryResetRequestSchema,
  GoogleAuthRequestSchema,
  ONBOARDING_ACCOUNT_ICON_KEYS,
  ONBOARDING_ACCOUNT_PRESETS,
  ONBOARDING_DEFAULT_CATEGORIES,
  OnboardingAccountInputSchema,
  OnboardingCreditCardInputSchema,
  SetPasswordRequestSchema,
  SUPPORTED_CURRENCY_CODES,
  SupportedCurrencyCodeSchema,
  UpdateCurrencyRateRequestSchema,
  UserProfileSchema,
  UserSchema,
} from '@sistema-contable/shared';

describe('SCO-47 Phase 1 Shared Contracts', () => {
  const validUuid = '11111111-1111-4111-8111-111111111111';
  const validUuid2 = '22222222-2222-4222-8222-222222222222';

  describe('AuthErrorCode & UserSchema', () => {
    it('exposes all new SCO-47 auth error codes', () => {
      expect(AuthErrorCode.GOOGLE_TOKEN_INVALID).toBe('AUTH_GOOGLE_TOKEN_INVALID');
      expect(AuthErrorCode.GOOGLE_EMAIL_NOT_VERIFIED).toBe('AUTH_GOOGLE_EMAIL_NOT_VERIFIED');
      expect(AuthErrorCode.REFRESH_TOKEN_INVALID).toBe('AUTH_REFRESH_TOKEN_INVALID');
      expect(AuthErrorCode.REFRESH_TOKEN_REUSED).toBe('AUTH_REFRESH_TOKEN_REUSED');
      expect(AuthErrorCode.ONBOARDING_ALREADY_COMPLETED).toBe('ONBOARDING_ALREADY_COMPLETED');
      expect(AuthErrorCode.PASSWORD_ALREADY_SET).toBe('AUTH_PASSWORD_ALREADY_SET');
    });

    it('validates extended UserSchema with onboarding and currency fields', () => {
      const parsed = UserSchema.parse({
        id: validUuid,
        fullName: 'Juan Pérez',
        email: 'juan@example.com',
        avatarUrl: 'https://example.com/avatar.png',
        isOnboarded: true,
        hasPassword: false,
        baseCurrencyId: validUuid2,
        baseCurrency: {
          id: validUuid2,
          code: 'PYG',
          name: 'Guaraní Paraguayo',
          symbol: '₲',
          decimalPlaces: 0,
          isBase: true,
          rateToBase: 1,
        },
        createdAt: '2026-12-17T00:00:00.000Z',
      });

      expect(parsed.isOnboarded).toBe(true);
      expect(parsed.hasPassword).toBe(false);
      expect(parsed.baseCurrency?.code).toBe('PYG');

      const profile = UserProfileSchema.parse(parsed);
      expect(profile.email).toBe('juan@example.com');

      expect(
        CurrencySummarySchema.safeParse({
          id: validUuid2,
          code: 'XYZ',
          name: 'Unknown',
          symbol: 'X',
          decimalPlaces: 2,
          isBase: false,
          rateToBase: 1,
        }).success,
      ).toBe(false);
      expect(SupportedCurrencyCodeSchema.safeParse('PYG').success).toBe(true);
      expect(SupportedCurrencyCodeSchema.safeParse('XYZ').success).toBe(false);
    });
  });

  describe('UpdateCurrencyRateRequestSchema', () => {
    it('accepts positive rates and rejects zero or negative rates', () => {
      expect(UpdateCurrencyRateRequestSchema.safeParse({ rateToBase: 1200.5 }).success).toBe(true);
      expect(UpdateCurrencyRateRequestSchema.safeParse({ rateToBase: 0 }).success).toBe(false);
      expect(UpdateCurrencyRateRequestSchema.safeParse({ rateToBase: -10 }).success).toBe(false);
    });
  });

  describe('GoogleAuthRequestSchema & SetPasswordRequestSchema', () => {
    it('validates GoogleAuthRequestSchema', () => {
      expect(GoogleAuthRequestSchema.safeParse({ idToken: 'valid-token' }).success).toBe(true);
      expect(GoogleAuthRequestSchema.safeParse({ idToken: '' }).success).toBe(false);
      expect(GoogleAuthRequestSchema.safeParse({}).success).toBe(false);
    });

    it('validates SetPasswordRequestSchema against password complexity', () => {
      expect(SetPasswordRequestSchema.safeParse({ newPassword: 'secret123' }).success).toBe(true);
      expect(SetPasswordRequestSchema.safeParse({ newPassword: '12345' }).success).toBe(false);
    });
  });

  describe('FactoryResetRequestSchema & DeleteAccountRequestSchema', () => {
    it('accepts either currentPassword or googleIdToken for FactoryResetRequestSchema', () => {
      expect(
        FactoryResetRequestSchema.safeParse({
          confirmationPhrase: FACTORY_RESET_PHRASE,
          currentPassword: 'password123',
        }).success,
      ).toBe(true);

      expect(
        FactoryResetRequestSchema.safeParse({
          confirmationPhrase: FACTORY_RESET_PHRASE,
          googleIdToken: 'google-id-token',
        }).success,
      ).toBe(true);

      expect(
        FactoryResetRequestSchema.safeParse({
          confirmationPhrase: FACTORY_RESET_PHRASE,
        }).success,
      ).toBe(false);

      expect(
        FactoryResetRequestSchema.safeParse({
          confirmationPhrase: FACTORY_RESET_PHRASE,
          currentPassword: '   ',
          googleIdToken: '   ',
        }).success,
      ).toBe(false);
    });

    it('accepts either currentPassword or googleIdToken for DeleteAccountRequestSchema', () => {
      expect(
        DeleteAccountRequestSchema.safeParse({
          confirmationPhrase: DELETE_ACCOUNT_PHRASE,
          currentPassword: 'password123',
        }).success,
      ).toBe(true);

      expect(
        DeleteAccountRequestSchema.safeParse({
          confirmationPhrase: DELETE_ACCOUNT_PHRASE,
          googleIdToken: 'google-id-token',
        }).success,
      ).toBe(true);

      expect(
        DeleteAccountRequestSchema.safeParse({
          confirmationPhrase: DELETE_ACCOUNT_PHRASE,
        }).success,
      ).toBe(false);

      expect(
        DeleteAccountRequestSchema.safeParse({
          confirmationPhrase: 'WRONG PHRASE',
          currentPassword: 'password123',
        }).success,
      ).toBe(false);
    });
  });

  describe('Onboarding Schemas', () => {
    it('validates OnboardingAccountInputSchema', () => {
      expect(
        OnboardingAccountInputSchema.safeParse({
          name: '  Banco Continental  ',
          currencyId: validUuid,
          initialBalance: 0,
        }).success,
      ).toBe(true);

      expect(
        OnboardingAccountInputSchema.safeParse({
          name: '   ',
          currencyId: validUuid,
          initialBalance: 100,
        }).success,
      ).toBe(false);

      expect(
        OnboardingAccountInputSchema.safeParse({
          name: 'Efectivo',
          currencyId: validUuid,
          initialBalance: -1,
        }).success,
      ).toBe(false);
    });

    it('validates OnboardingCreditCardInputSchema with defaults', () => {
      const parsed = OnboardingCreditCardInputSchema.parse({
        name: 'Visa Itaú',
        currencyId: validUuid,
        defaultClosingDay: 20,
        defaultDueDay: 5,
      });

      expect(parsed.openingBalance).toBe(0);

      expect(
        OnboardingCreditCardInputSchema.safeParse({
          name: 'Visa',
          currencyId: validUuid,
          defaultClosingDay: 32,
          defaultDueDay: 5,
        }).success,
      ).toBe(false);

      expect(
        OnboardingCreditCardInputSchema.safeParse({
          name: 'Visa',
          currencyId: validUuid,
          defaultClosingDay: 10,
          defaultDueDay: 0,
        }).success,
      ).toBe(false);

      expect(
        OnboardingCreditCardInputSchema.safeParse({
          name: 'Visa',
          currencyId: validUuid,
          defaultClosingDay: 10,
          defaultDueDay: 20,
          creditLimit: 0,
        }).success,
      ).toBe(false);
    });

    it('validates CompleteOnboardingRequestSchema and defaults creditCards to []', () => {
      const parsed = CompleteOnboardingRequestSchema.parse({
        baseCurrencyId: validUuid,
        accounts: [
          {
            name: 'Efectivo',
            currencyId: validUuid,
            initialBalance: 50000,
          },
        ],
      });

      expect(parsed.creditCards).toEqual([]);
      expect(parsed.accounts).toHaveLength(1);
    });
  });

  describe('Currency Catalog & Onboarding Presets', () => {
    it('contains all 6 supported currencies with PYG as global default', () => {
      expect(SUPPORTED_CURRENCY_CODES).toEqual(['PYG', 'USD', 'ARS', 'BRL', 'EUR', 'MXN']);
      expect(CURRENCY_CATALOG_DEFAULTS).toHaveLength(6);

      const byCode = Object.fromEntries(CURRENCY_CATALOG_DEFAULTS.map((c) => [c.code, c]));
      expect(byCode.PYG).toMatchObject({
        symbol: '₲',
        decimalPlaces: 0,
        defaultRateToUsd: 7500,
        isGlobalDefault: true,
      });
      expect(byCode.USD).toMatchObject({
        symbol: 'u$s',
        decimalPlaces: 2,
        defaultRateToUsd: 1,
        isGlobalDefault: false,
      });
      expect(byCode.ARS).toMatchObject({
        symbol: '$',
        decimalPlaces: 2,
        defaultRateToUsd: 1150,
        isGlobalDefault: false,
      });
      expect(byCode.BRL).toMatchObject({
        symbol: 'R$',
        decimalPlaces: 2,
        defaultRateToUsd: 5.8,
        isGlobalDefault: false,
      });
      expect(byCode.EUR).toMatchObject({
        symbol: '€',
        decimalPlaces: 2,
        defaultRateToUsd: 0.92,
        isGlobalDefault: false,
      });
      expect(byCode.MXN).toMatchObject({
        symbol: 'MX$',
        decimalPlaces: 2,
        defaultRateToUsd: 20,
        isGlobalDefault: false,
      });
    });

    it('provides universal brand-agnostic account presets with valid icon keys', () => {
      expect(Array.isArray(ONBOARDING_ACCOUNT_PRESETS)).toBe(true);
      expect(ONBOARDING_ACCOUNT_PRESETS.length).toBeGreaterThan(0);

      const seenNames = new Set<string>();
      for (const preset of ONBOARDING_ACCOUNT_PRESETS) {
        const normalized = preset.name.trim().toLowerCase();
        expect(normalized.length).toBeGreaterThan(0);
        expect(seenNames.has(normalized)).toBe(false);
        seenNames.add(normalized);
        expect(ONBOARDING_ACCOUNT_ICON_KEYS).toContain(preset.iconKey);
      }
    });

    it('defines non-empty income and expense default categories using AccountType', () => {
      expect(ONBOARDING_DEFAULT_CATEGORIES.some((c) => c.type === AccountType.INCOME)).toBe(true);
      expect(ONBOARDING_DEFAULT_CATEGORIES.some((c) => c.type === AccountType.EXPENSE)).toBe(true);
    });
  });
});
