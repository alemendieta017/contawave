import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  AuthErrorCode,
  CompleteOnboardingResponse,
  CurrencySummary,
  UserProfile,
} from '@sistema-contable/shared';
import OnboardingWizard from '../components/onboarding/OnboardingWizard';
import {
  detectRecommendedCurrencyCode,
  parseAmountInput,
} from '../components/onboarding/currency-detection';
import { APP_ROUTES } from '../lib/routes';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../components/brand/BrandLogo', () => {
  return function MockBrandLogo() {
    return <div data-testid="brand-logo">Contawave</div>;
  };
});

jest.mock('../services/api', () => ({
  api: {
    currencies: {
      list: jest.fn(),
    },
    onboarding: {
      complete: jest.fn(),
    },
  },
}));

const MOCK_CURRENCIES: CurrencySummary[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    code: 'PYG',
    name: 'Guaraní Paraguayo',
    symbol: '₲',
    decimalPlaces: 0,
    isBase: true,
    rateToBase: 1,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    code: 'USD',
    name: 'Dólar Estadounidense',
    symbol: 'u$s',
    decimalPlaces: 2,
    isBase: false,
    rateToBase: 7500,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    code: 'ARS',
    name: 'Peso Argentino',
    symbol: '$',
    decimalPlaces: 2,
    isBase: false,
    rateToBase: 6.5,
  },
  {
    id: '44444444-4444-4444-8444-444444444444',
    code: 'BRL',
    name: 'Real Brasileño',
    symbol: 'R$',
    decimalPlaces: 2,
    isBase: false,
    rateToBase: 1300,
  },
  {
    id: '55555555-5555-4555-8555-555555555555',
    code: 'EUR',
    name: 'Euro',
    symbol: '€',
    decimalPlaces: 2,
    isBase: false,
    rateToBase: 8100,
  },
  {
    id: '66666666-6666-4666-8666-666666666666',
    code: 'MXN',
    name: 'Peso Mexicano',
    symbol: 'MX$',
    decimalPlaces: 2,
    isBase: false,
    rateToBase: 375,
  },
];

const INCOMPLETE_USER: UserProfile = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  fullName: 'María López',
  email: 'maria@example.com',
  isOnboarded: false,
  hasPassword: true,
  baseCurrencyId: null,
};

function mockLocale(timeZone: string, language: string) {
  jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(
    () =>
      ({
        resolvedOptions: () => ({ timeZone }),
      }) as unknown as Intl.DateTimeFormat,
  );
  Object.defineProperty(window.navigator, 'language', {
    configurable: true,
    value: language,
  });
}

describe('OnboardingWizard', () => {
  const mockRefreshUser = jest.fn();
  const mockCompleteOnboarding = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockLocale('America/Asuncion', 'es-PY');
    mockRefreshUser.mockResolvedValue(undefined);
    (useAuth as jest.Mock).mockReturnValue({
      user: INCOMPLETE_USER,
      refreshUser: mockRefreshUser,
      completeOnboarding: mockCompleteOnboarding,
    });
    (api.currencies.list as jest.Mock).mockResolvedValue(MOCK_CURRENCIES);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('detectRecommendedCurrencyCode', () => {
    test.each([
      ['America/Asuncion', 'es-PY', 'PYG'],
      ['America/Argentina/Buenos_Aires', 'es-AR', 'ARS'],
      ['America/Sao_Paulo', 'pt-BR', 'BRL'],
      ['America/Fortaleza', 'en-US', 'BRL'],
      ['America/Manaus', 'en-US', 'BRL'],
      ['America/Mexico_City', 'es-MX', 'MXN'],
      ['Europe/Madrid', 'es-ES', 'EUR'],
      ['America/New_York', 'fr-FR', 'EUR'],
      ['America/New_York', 'de-DE', 'EUR'],
      ['America/New_York', 'es-ES', 'EUR'],
      ['America/New_York', 'en-US', 'USD'],
    ] as const)('maps %s / %s -> %s', (tz, lang, expected) => {
      mockLocale(tz, lang);
      expect(detectRecommendedCurrencyCode()).toBe(expected);
    });
  });

  describe('parseAmountInput', () => {
    test('parses es-PY/es-AR thousands separators and comma decimals accurately', () => {
      expect(parseAmountInput('')).toBe(0);
      expect(parseAmountInput('150.000')).toBe(150000);
      expect(parseAmountInput('1.500,50')).toBe(1500.5);
      expect(parseAmountInput('1.250.000')).toBe(1250000);
      expect(parseAmountInput('-100')).toBe(-100);
      expect(Number.isNaN(parseAmountInput('abc'))).toBe(true);
    });
  });

  test('renders loading skeleton and allows retry if fetching currencies fails', async () => {
    (api.currencies.list as jest.Mock)
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(MOCK_CURRENCIES);

    render(<OnboardingWizard />);

    expect(screen.getByTestId('onboarding-loading-skeleton')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Reintentar/i }));

    await waitFor(() => {
      expect(screen.getByText('Elegí tu moneda principal')).toBeInTheDocument();
    });
  });

  test('pre-selects regional currency, shows universal brand-agnostic chips, supports multiple editable accounts, custom row, validation and skip to $0', async () => {
    mockLocale('America/New_York', 'en-US');

    render(<OnboardingWizard />);

    await waitFor(() => {
      expect(screen.getByText('Elegí tu moneda principal')).toBeInTheDocument();
    });

    // USD should be pre-selected and marked Recomendada
    const usdCard = screen.getByRole('radio', { name: /USD/i });
    expect(usdCard).toHaveAttribute('aria-checked', 'true');
    expect(usdCard).toHaveTextContent('Recomendada');

    // Switch to PYG and continue to Step 2
    fireEvent.click(screen.getByRole('radio', { name: /PYG/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));

    expect(screen.getByText('¿Dónde tenés tu dinero hoy?')).toBeInTheDocument();

    // Universal chips are shown and no local bank brands appear
    expect(screen.getByRole('button', { name: /Efectivo/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Cuenta bancaria/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Billetera digital/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Caja de ahorro/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Inversiones/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Otra cuenta/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Itaú Paraguay/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ueno bank/i })).not.toBeInTheDocument();

    // Add two bank accounts -> auto-numbered and editable inline
    const bankChip = screen.getByRole('button', { name: /^Cuenta bancaria$/i });
    fireEvent.click(bankChip);
    fireEvent.click(bankChip);

    const firstAccountName = screen.getByLabelText('Nombre de la cuenta 1');
    const secondAccountName = screen.getByLabelText('Nombre de la cuenta 2');
    expect(firstAccountName).toHaveValue('Cuenta bancaria');
    expect(secondAccountName).toHaveValue('Cuenta bancaria 2');

    // Rename inline + enter balance
    fireEvent.change(firstAccountName, { target: { value: 'Mi cuenta sueldo' } });
    const firstBalance = screen.getByLabelText('Saldo inicial de Mi cuenta sueldo');
    expect(firstBalance).toHaveAttribute('inputmode', 'numeric');
    fireEvent.change(firstBalance, { target: { value: '150000' } });

    expect(screen.getByTestId('onboarding-total-assets-preview')).toHaveTextContent('150.000');

    // Add blank custom row via "+ Otra cuenta" -> empty name validation blocks Continue
    fireEvent.click(screen.getByRole('button', { name: /Otra cuenta/i }));
    const customAccountName = screen.getByLabelText('Nombre de la cuenta 3');
    expect(customAccountName).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Ingresá un nombre para todas las cuentas/i,
    );

    // Duplicate name validation blocks Continue
    fireEvent.change(customAccountName, { target: { value: 'mi cuenta sueldo' } });
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Ya tenés más de una cuenta llamada/i);

    // Go back, switch to USD, verify same universal chips appear (no Wise)
    fireEvent.click(screen.getByRole('button', { name: /Volver/i }));
    fireEvent.click(screen.getByRole('radio', { name: /USD/i }));
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));

    expect(screen.getByRole('button', { name: /Billetera digital/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Wise/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Billetera digital/i }));
    fireEvent.click(screen.getByRole('button', { name: /Otra cuenta/i }));
    const walletBalance = screen.getByLabelText('Saldo inicial de Billetera digital');
    expect(walletBalance).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(walletBalance, { target: { value: '500' } });

    // Skip & start in $0 drops unnamed rows, resets balances and moves to Step 3
    fireEvent.click(screen.getByRole('button', { name: /Omitir y empezar en u\$s0/i }));

    expect(screen.getByText('¿Querés sumar tus tarjetas de crédito?')).toBeInTheDocument();

    // Go back to Step 2 and verify blank row was dropped and balance was zeroed
    fireEvent.click(screen.getByRole('button', { name: /Volver/i }));
    expect(screen.getByLabelText('Nombre de la cuenta 1')).toHaveValue('Billetera digital');
    expect(screen.queryByLabelText('Nombre de la cuenta 2')).not.toBeInTheDocument();
    expect(screen.getByTestId('onboarding-total-assets-preview')).toHaveTextContent('0,00');
  });

  test('validates Step 3 credit card fields and defers setUserProfile until Step 4 CTA click', async () => {
    const completionResponse: CompleteOnboardingResponse = {
      success: true,
      initialAssets: 500000,
      initialLiabilities: 100000,
      initialNetWorth: 400000,
      openingTransactionId: '99999999-9999-4999-8999-999999999999',
      accountsCreated: 1,
      creditCardsCreated: 1,
      user: {
        ...INCOMPLETE_USER,
        isOnboarded: true,
        baseCurrencyId: MOCK_CURRENCIES[0].id,
      },
    };
    (api.onboarding.complete as jest.Mock).mockResolvedValue(completionResponse);

    render(<OnboardingWizard />);

    await waitFor(() => {
      expect(screen.getByText('Elegí tu moneda principal')).toBeInTheDocument();
    });

    // Step 1 -> Step 2 (PYG pre-selected)
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));

    // Step 2: select Efectivo with 500000
    fireEvent.click(screen.getByRole('button', { name: /Efectivo/i }));
    fireEvent.change(screen.getByLabelText('Saldo inicial de Efectivo'), {
      target: { value: '500000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));

    // Step 3: default is simple path
    const simpleRadio = screen.getByRole('radio', {
      name: /No por ahora, quiero empezar simple \(Recomendado\)/i,
    });
    expect(simpleRadio).toHaveAttribute('aria-checked', 'true');

    // Opt in to credit cards
    fireEvent.click(screen.getByRole('radio', { name: /Sí, agregar mis tarjetas/i }));

    // Validation check: invalid closing day (>31)
    fireEvent.change(screen.getByLabelText('Nombre de la tarjeta'), {
      target: { value: 'Visa Itaú' },
    });
    fireEvent.change(screen.getByLabelText('Día de cierre (1-31)'), {
      target: { value: '35' },
    });
    fireEvent.change(screen.getByLabelText('Día de vencimiento (1-31)'), {
      target: { value: '5' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Finalizar configuración/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/entre 1 y 31/i);
    expect(api.onboarding.complete).not.toHaveBeenCalled();

    // Fix closing day, add negative balance -> validation error
    fireEvent.change(screen.getByLabelText('Día de cierre (1-31)'), {
      target: { value: '20' },
    });
    fireEvent.change(screen.getByLabelText('Saldo actual (opcional)'), {
      target: { value: '-100' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Finalizar configuración/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/no puede ser negativo/i);
    expect(api.onboarding.complete).not.toHaveBeenCalled();

    // Enter valid credit limit and opening balance
    fireEvent.change(screen.getByLabelText('Límite de crédito (opcional)'), {
      target: { value: '2000000' },
    });
    fireEvent.change(screen.getByLabelText('Saldo actual (opcional)'), {
      target: { value: '100000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Finalizar configuración/i }));

    await waitFor(() => {
      expect(api.onboarding.complete).toHaveBeenCalledWith({
        baseCurrencyId: MOCK_CURRENCIES[0].id,
        accounts: [
          {
            name: 'Efectivo',
            currencyId: MOCK_CURRENCIES[0].id,
            initialBalance: 500000,
          },
        ],
        creditCards: [
          {
            name: 'Visa Itaú',
            currencyId: MOCK_CURRENCIES[0].id,
            defaultClosingDay: 20,
            defaultDueDay: 5,
            creditLimit: 2000000,
            openingBalance: 100000,
          },
        ],
      });
    });

    // Step 4 Celebration renders
    await waitFor(() => {
      expect(screen.getByText('¡Tu espacio financiero está listo!')).toBeInTheDocument();
    });

    expect(screen.getByText('Activos Iniciales')).toBeInTheDocument();
    expect(screen.getByText('Pasivos Iniciales')).toBeInTheDocument();
    expect(screen.getByText('Patrimonio Neto Inicial')).toBeInTheDocument();
    expect(screen.getByText('₲ 400.000')).toBeInTheDocument();

    // CRITICAL REDIRECT-RACE GUARD: AuthContext MUST NOT be updated until CTA click!
    expect(mockCompleteOnboarding).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: /Registrar mi primer gasto/i }));

    expect(mockCompleteOnboarding).toHaveBeenCalledWith(
      completionResponse.user,
      APP_ROUTES.NEW_TRANSACTION,
    );
    expect(mockReplace).not.toHaveBeenCalledWith(APP_ROUTES.TRANSACTIONS);
  });

  test('handles 409 ONBOARDING_ALREADY_COMPLETED by refreshing user and redirecting to /dashboard', async () => {
    const conflictError = Object.assign(new Error('Already onboarded'), {
      status: 409,
      code: AuthErrorCode.ONBOARDING_ALREADY_COMPLETED,
    });
    (api.onboarding.complete as jest.Mock).mockRejectedValue(conflictError);

    render(<OnboardingWizard />);

    await waitFor(() => {
      expect(screen.getByText('Elegí tu moneda principal')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Continuar/i }));
    fireEvent.click(screen.getByRole('button', { name: /Omitir y empezar en/i }));
    fireEvent.click(screen.getByRole('button', { name: /Finalizar configuración/i }));

    await waitFor(() => {
      expect(mockRefreshUser).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/dashboard');
    });
  });
});
