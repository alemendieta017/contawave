import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import CategoriesPage from '../app/categories/page';
import { api } from '../services/api';
import { useSearch } from '../lib/search-context';

jest.mock('../services/api', () => ({
  api: {
    accounts: {
      summary: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
  },
}));

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/categories',
}));

jest.mock('../lib/search-context', () => ({
  useSearch: jest.fn(),
}));

describe('CategoriesPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSearch as jest.Mock).mockReturnValue({ searchQuery: '' });
    (api.currencies.list as jest.Mock).mockResolvedValue([
      { id: 'cur-1', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true, rateToBase: 1 },
    ]);
    (api.accounts.summary as jest.Mock).mockResolvedValue({
      netWorth: 999999,
      totalAssets: 999999,
      totalLiabilities: 0,
      accounts: [
        {
          id: 'asset-1',
          name: 'Banco Itaú',
          type: 'ASSET',
          status: 'ACTIVE',
          balance: 999999,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
        },
        {
          id: 'inc-1',
          name: 'Salario',
          type: 'INCOME',
          status: 'ACTIVE',
          balance: 5000000,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
        },
        {
          id: 'exp-1',
          name: 'Alimentación',
          type: 'EXPENSE',
          status: 'ACTIVE',
          balance: 1200000,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
        },
      ],
    });
  });

  test('shows only INCOME/EXPENSE categories without patrimonial KPIs and filters by type', async () => {
    render(<CategoriesPage />);

    await waitFor(() => {
      expect(screen.getByText('Salario')).toBeInTheDocument();
      expect(screen.getByText('Alimentación')).toBeInTheDocument();
    });

    expect(screen.queryByText('Banco Itaú')).not.toBeInTheDocument();
    expect(screen.queryByText('Patrimonio neto')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Ingresos/i }));
    expect(screen.getByText('Salario')).toBeInTheDocument();
    expect(screen.queryByText('Alimentación')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Gastos/i }));
    expect(screen.getByText('Alimentación')).toBeInTheDocument();
    expect(screen.queryByText('Salario')).not.toBeInTheDocument();
  });

  test('opens AccountModal scoped to CATEGORIES when clicking Nueva categoría', async () => {
    render(<CategoriesPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Nueva categoría/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Nueva categoría/i }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('heading', { name: 'Nueva categoría' })).toBeInTheDocument();
    expect(screen.getByText('Nombre de la categoría')).toBeInTheDocument();
    expect(screen.getByText('Gasto')).toBeInTheDocument();
    expect(screen.queryByText(/Es cuenta de Efectivo\/Banco/i)).not.toBeInTheDocument();
  });
});
