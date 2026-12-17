import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import AccountsPage from '../app/accounts/page';
import { api } from '../services/api';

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
  useSearch: () => ({ searchQuery: '' }),
}));

jest.mock('lucide-react', () => ({
  Plus: () => <span data-testid="plus-icon">+</span>,
  Wallet: () => <span data-testid="wallet-icon">Wallet</span>,
  ShieldAlert: () => <span data-testid="shield-icon">Shield</span>,
  BadgeAlert: () => <span data-testid="badge-icon">Badge</span>,
  Building2: () => <span data-testid="building-icon">Building</span>,
  Trash2: () => <span data-testid="trash-icon">Trash</span>,
  Edit2: () => <span data-testid="edit-icon">Edit</span>,
  Banknote: () => <span data-testid="banknote-icon">Banknote</span>,
  Eye: () => <span data-testid="eye-icon">Eye</span>,
  EyeOff: () => <span data-testid="eyeoff-icon">EyeOff</span>,
  Briefcase: () => <span data-testid="briefcase-icon">Briefcase</span>,
  Tags: () => <span data-testid="tags-icon">Tags</span>,
  Layers: () => <span data-testid="layers-icon">Layers</span>,
  ArrowUpRight: () => <span data-testid="arrow-up-icon">ArrowUp</span>,
  ArrowDownRight: () => <span data-testid="arrow-down-icon">ArrowDown</span>,
  X: () => <span data-testid="x-icon">X</span>,
  AlertCircle: () => <span data-testid="alert-icon">Alert</span>,
  ChevronDown: () => <span data-testid="chevron-icon">Chevron</span>,
  Check: () => <span data-testid="check-icon">Check</span>,
}));

describe('Accounts Empty State & Legacy Cleanup (SCO-34)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.currencies.list as jest.Mock).mockResolvedValue([
      { id: 'cur-base', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true, rateToBase: 1 },
    ]);
  });

  test('does not render legacy Generar Cuentas Predeterminadas button and opens manual modal via Crear primera cuenta CTA', async () => {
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
      expect(screen.getByText('Crear Cuenta o Categoría')).toBeInTheDocument();
    });
  });
});
