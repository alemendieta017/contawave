import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AccountsPage from '../app/accounts/page';
import { api } from '../services/api';

import { useSearch } from '../lib/search-context';

jest.mock('../services/api', () => ({
  api: {
    accounts: {
      summary: jest.fn(),
      create: jest.fn(),
      delete: jest.fn(),
      update: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
  },
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/accounts',
  useSearchParams: () => ({ get: jest.fn() }),
}));

jest.mock('../lib/search-context', () => ({
  useSearch: jest.fn(),
}));

jest.mock('lucide-react', () => {
  return new Proxy(
    {},
    {
      get: (_target, prop) => {
        if (prop === '__esModule') return true;
        const Icon = () => <span data-testid={`${String(prop).toLowerCase()}-icon`} />;
        return Icon;
      },
    },
  );
});

describe('Accounts Empty State & Legacy Cleanup (SCO-34)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSearch as jest.Mock).mockReturnValue({ searchQuery: '' });
    (api.currencies.list as jest.Mock).mockResolvedValue([
      { id: 'cur-base', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true, rateToBase: 1 },
    ]);
  });

  test('does not render legacy Generar Cuentas Predeterminadas button and opens manual modal via Crear primera cuenta CTA when accounts is empty', async () => {
    (api.accounts.summary as jest.Mock).mockResolvedValue({
      netWorth: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      accounts: [],
    });

    render(<AccountsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Crear primera cuenta/i })).toBeInTheDocument();
    });

    expect(screen.queryByText('Generar Cuentas Predeterminadas')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Generar Cuentas Predeterminadas/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Crear primera cuenta/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Nueva cuenta' })).toBeInTheDocument();
    });
  });

  test('renders Crear primera cuenta empty state on Cuentas de Dinero tab when only system or category accounts exist', async () => {
    (api.accounts.summary as jest.Mock).mockResolvedValue({
      netWorth: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      accounts: [
        {
          id: 'cat-1',
          name: 'Salario',
          type: 'INCOME',
          status: 'ACTIVE',
          balance: 0,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
        },
        {
          id: 'sys-1',
          name: 'Capital',
          type: 'EQUITY',
          status: 'ACTIVE',
          balance: 0,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
        },
      ],
    });

    render(<AccountsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Crear primera cuenta/i })).toBeInTheDocument();
    });

    expect(screen.queryByText('Generar Cuentas Predeterminadas')).not.toBeInTheDocument();
    expect(screen.queryByText(/No se encontraron cuentas que coincidan/i)).not.toBeInTheDocument();
  });

  test('renders Crear primera cuenta CTA banner on Cuentas de Dinero tab when only system control accounts exist (post-$0 onboarding)', async () => {
    (api.accounts.summary as jest.Mock).mockResolvedValue({
      netWorth: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      accounts: [
        {
          id: 'sys-ar',
          name: 'Cuentas por Cobrar',
          type: 'ASSET',
          status: 'ACTIVE',
          systemRole: 'ACCOUNTS_RECEIVABLE',
          isControlAccount: true,
          balance: 0,
          currencyCode: 'USD',
          currencySymbol: 'u$s',
          decimalPlaces: 2,
        },
        {
          id: 'sys-ap',
          name: 'Cuentas por Pagar',
          type: 'LIABILITY',
          status: 'ACTIVE',
          systemRole: 'ACCOUNTS_PAYABLE',
          isControlAccount: true,
          balance: 0,
          currencyCode: 'USD',
          currencySymbol: 'u$s',
          decimalPlaces: 2,
        },
      ],
    });

    render(<AccountsPage />);

    await waitFor(() => {
      expect(screen.getByText('Aún no tienes cuentas creadas')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Crear primera cuenta/i })).toBeInTheDocument();
    expect(screen.queryByText('Generar Cuentas Predeterminadas')).not.toBeInTheDocument();
  });

  test('renders search-empty message only when searchQuery is non-empty', async () => {
    (useSearch as jest.Mock).mockReturnValue({ searchQuery: 'Inexistente' });
    (api.accounts.summary as jest.Mock).mockResolvedValue({
      netWorth: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      accounts: [
        {
          id: 'cat-1',
          name: 'Salario',
          type: 'INCOME',
          status: 'ACTIVE',
          balance: 0,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
        },
      ],
    });

    render(<AccountsPage />);

    await waitFor(() => {
      expect(
        screen.getByText(/No encontramos cuentas que coincidan con "Inexistente"/i),
      ).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /Crear primera cuenta/i })).not.toBeInTheDocument();
  });
});
