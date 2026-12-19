import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import Sidebar from '../components/Sidebar';

let mockPathname = '/dashboard';
const mockToggleTheme = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

jest.mock('../lib/theme-context', () => ({
  useTheme: () => ({
    theme: 'light',
    toggleTheme: mockToggleTheme,
  }),
}));

describe('Sidebar Component (Flat Architecture)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPathname = '/dashboard';
    localStorage.clear();
  });

  test('renders 4 static sections with zero accordions and zero stats link', () => {
    render(<Sidebar />);

    expect(screen.getByText('PRINCIPAL')).toBeInTheDocument();
    expect(screen.getByText('PLANIFICACIÓN')).toBeInTheDocument();
    expect(screen.getByText('OBLIGACIONES')).toBeInTheDocument();
    expect(screen.getByText('INFORMES')).toBeInTheDocument();

    expect(screen.getByRole('link', { name: 'Inicio' })).toHaveAttribute('href', '/dashboard');
    expect(screen.getByRole('link', { name: 'Transacciones' })).toHaveAttribute(
      'href',
      '/transactions',
    );
    expect(screen.getByRole('link', { name: 'Cuentas' })).toHaveAttribute('href', '/accounts');
    expect(screen.getByRole('link', { name: 'Categorías' })).toHaveAttribute('href', '/categories');
    expect(screen.getByRole('link', { name: 'Flujo de Caja' })).toHaveAttribute(
      'href',
      '/reports/cash-flow',
    );
    expect(screen.getByRole('link', { name: 'Presupuesto' })).toHaveAttribute(
      'href',
      '/budgets/matrix',
    );
    expect(screen.getByRole('link', { name: 'Pagos y Cobros' })).toHaveAttribute(
      'href',
      '/commitments',
    );
    expect(screen.getByRole('link', { name: 'Tarjetas' })).toHaveAttribute('href', '/credit-cards');
    expect(screen.getByRole('link', { name: 'Préstamos' })).toHaveAttribute('href', '/loans');
    expect(screen.getByRole('link', { name: 'Resultados' })).toHaveAttribute(
      'href',
      '/reports/income-statement/forecast',
    );
    expect(screen.getByRole('link', { name: 'Balance General' })).toHaveAttribute(
      'href',
      '/reports/balance-sheet',
    );
    expect(screen.getByRole('link', { name: 'Ajustes' })).toHaveAttribute('href', '/settings');

    expect(screen.queryByText('Estadísticas')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Cerrar sesión/i })).not.toBeInTheDocument();
  });

  test('uses hidden lg:flex breakpoint to avoid tablet dual navigation', () => {
    render(<Sidebar />);
    const aside = screen.getByLabelText('Barra lateral principal');
    expect(aside.className).toContain('hidden');
    expect(aside.className).toContain('lg:flex');
  });

  test('logo links to /dashboard and CTA links to /transactions/new', () => {
    render(<Sidebar />);
    expect(screen.getByRole('link', { name: /Ir al inicio/i })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(screen.getByRole('link', { name: /Nueva transacción/i })).toHaveAttribute(
      'href',
      '/transactions/new',
    );
  });

  test('persists collapse state and hides section labels without flyouts', () => {
    render(<Sidebar />);
    const collapseButton = screen.getByRole('button', { name: /Contraer barra lateral/i });
    fireEvent.click(collapseButton);

    expect(localStorage.getItem('sidebar_collapsed')).toBe('true');
    expect(screen.queryByText('PRINCIPAL')).not.toBeInTheDocument();
    expect(screen.getByTitle('Flujo de Caja')).toHaveAttribute('href', '/reports/cash-flow');
  });

  test('calls toggleTheme from footer button', () => {
    render(<Sidebar />);
    fireEvent.click(screen.getByRole('button', { name: /Activar modo oscuro/i }));
    expect(mockToggleTheme).toHaveBeenCalledTimes(1);
  });
});
