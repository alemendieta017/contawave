import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import Header from '../components/Header';

let mockPathname = '/transactions';
const mockSetSearchQuery = jest.fn();
const mockToggleTheme = jest.fn();
const mockPush = jest.fn();
const mockRefresh = jest.fn();
const mockLogout = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({
    push: mockPush,
    refresh: mockRefresh,
  }),
}));

jest.mock('../lib/search-context', () => ({
  useSearch: () => ({
    searchQuery: '',
    setSearchQuery: mockSetSearchQuery,
  }),
}));

jest.mock('../lib/theme-context', () => ({
  useTheme: () => ({
    theme: 'light',
    toggleTheme: mockToggleTheme,
  }),
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 'u-1',
      fullName: 'Alejandro Mendieta',
      email: 'ale@contawave.app',
      hasPassword: true,
      avatarUrl: null,
    },
    logout: mockLogout,
  }),
}));

describe('Contextual Header & HeaderProfileMenu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/transactions';
  });

  test('renders contextual search placeholder on /transactions, /accounts, and /categories', () => {
    const { rerender } = render(<Header />);
    expect(screen.getByPlaceholderText('Buscar transacciones...')).toBeInTheDocument();

    mockPathname = '/accounts';
    rerender(<Header />);
    expect(screen.getByPlaceholderText('Buscar cuentas...')).toBeInTheDocument();

    mockPathname = '/categories';
    rerender(<Header />);
    expect(screen.getByPlaceholderText('Buscar categorías...')).toBeInTheDocument();
  });

  test('renders segmented tabs for Presupuesto and hides search input', () => {
    mockPathname = '/budgets/matrix';
    render(<Header />);

    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Planificación' })[0]).toHaveAttribute(
      'href',
      '/budgets/matrix',
    );
    expect(screen.getAllByRole('link', { name: 'Control' })[0]).toHaveAttribute(
      'href',
      '/budgets/control',
    );
  });

  test('renders segmented tabs for Resultados and Proyectado badge on Flujo de Caja', () => {
    mockPathname = '/reports/income-statement/forecast';
    const { rerender } = render(<Header />);

    expect(screen.getAllByRole('link', { name: 'Proyección' })[0]).toHaveAttribute(
      'href',
      '/reports/income-statement/forecast',
    );
    expect(screen.getAllByRole('link', { name: 'Resumen mensual' })[0]).toHaveAttribute(
      'href',
      '/reports/income-statement',
    );

    mockPathname = '/reports/cash-flow';
    rerender(<Header />);
    expect(screen.getByText('Flujo de Caja')).toBeInTheDocument();
    expect(screen.getByText('Proyectado')).toBeInTheDocument();
  });

  test('renders HeaderProfileMenu strictly in Spanish with Lucide icons', () => {
    render(<Header />);

    fireEvent.click(screen.getByRole('button', { name: /Menú de perfil/i }));
    expect(
      screen.getByRole('menuitem', { name: /Seguridad \/ Cambiar contraseña/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Cerrar sesión/i })).toBeInTheDocument();
    expect(screen.queryByText(/Sign Out/i)).not.toBeInTheDocument();
  });
});
