import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import BottomNav from '../components/BottomNav';
import { api } from '../services/api';

let mockPathname = '/dashboard';

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

const mockToggleTheme = jest.fn();
let mockTheme = 'light';

jest.mock('../lib/theme-context', () => ({
  useTheme: () => ({
    theme: mockTheme,
    toggleTheme: mockToggleTheme,
  }),
}));

jest.mock('../services/api', () => ({
  api: {
    auth: {
      logout: jest.fn(),
    },
  },
}));

describe('BottomNav & MobileNavDrawer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/dashboard';
    mockTheme = 'light';
  });

  test('renders 5 mobile slots without /stats', () => {
    render(<BottomNav />);

    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', '/dashboard');
    expect(screen.getByRole('link', { name: /Registro de transacciones/i })).toHaveAttribute(
      'href',
      '/transactions',
    );
    expect(screen.getByRole('link', { name: /Nueva transacción/i })).toHaveAttribute(
      'href',
      '/transactions/new',
    );
    expect(screen.getByRole('link', { name: /Cuentas/i })).toHaveAttribute('href', '/accounts');
    expect(screen.getByRole('button', { name: /Abrir más opciones de menú/i })).toBeInTheDocument();
    expect(screen.queryByText(/Estadísticas/i)).not.toBeInTheDocument();
  });

  test('opens drawer with 3 categorized sections and min-h-12 touch targets', () => {
    render(<BottomNav />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir más opciones de menú/i }));

    expect(screen.getByRole('region', { name: /Patrimonio y plan/i })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Obligaciones/i })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: /Informes/i })).toBeInTheDocument();

    const categoriesLink = screen.getByRole('link', { name: 'Categorías' });
    expect(categoriesLink).toHaveAttribute('href', '/categories');
    expect(categoriesLink.className).toContain('min-h-12');

    const settingsLink = screen.getByRole('link', { name: 'Ajustes' });
    expect(settingsLink).toHaveAttribute('href', '/settings');

    fireEvent.click(categoriesLink);
    expect(screen.queryByRole('dialog', { name: /Menú de navegación/i })).not.toBeInTheDocument();
  });

  test('closes drawer on Escape key press', () => {
    render(<BottomNav />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir más opciones de menú/i }));
    expect(screen.getByRole('dialog', { name: /Menú de navegación/i })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: /Menú de navegación/i })).not.toBeInTheDocument();
  });

  test('handles footer theme toggle and logout actions', () => {
    render(<BottomNav />);

    fireEvent.click(screen.getByRole('button', { name: /Abrir más opciones de menú/i }));
    fireEvent.click(screen.getByRole('button', { name: /Cambiar tema/i }));
    expect(mockToggleTheme).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Abrir más opciones de menú/i }));
    fireEvent.click(screen.getByRole('button', { name: /Cerrar sesión/i }));
    expect(api.auth.logout).toHaveBeenCalledTimes(1);
  });
});
