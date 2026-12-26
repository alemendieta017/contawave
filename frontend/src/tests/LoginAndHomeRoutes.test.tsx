import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import HomePage from '../app/page';
import LoginPage from '../app/login/page';
import SignupPage from '../app/signup/page';
import { useAuth } from '../context/AuthContext';

const mockRedirect = jest.fn();
const mockReplace = jest.fn();
const mockRefresh = jest.fn();

jest.mock('next/navigation', () => ({
  redirect: (...args: unknown[]) => mockRedirect(...args),
  useRouter: () => ({
    replace: mockReplace,
    refresh: mockRefresh,
  }),
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../components/auth/GoogleSignInButton', () => ({
  GoogleAuthDividerSection: () => <div data-testid="mock-google-section">Google Auth</div>,
}));

describe('Auth Routes', () => {
  const mockLogin = jest.fn();
  const mockSignup = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (useAuth as jest.Mock).mockReturnValue({
      login: mockLogin,
      signup: mockSignup,
    });
  });

  it('redirects / to /login', () => {
    HomePage();
    expect(mockRedirect).toHaveBeenCalledWith('/login');
  });

  it('renders login page inside AuthShell with logo outside card and submits credentials', async () => {
    mockLogin.mockResolvedValue({
      id: 'u-1',
      fullName: 'Ana',
      email: 'ana@example.com',
      isOnboarded: true,
      hasPassword: true,
    });

    render(<LoginPage />);

    const heading = screen.getByRole('heading', { name: 'Iniciar sesión' });
    const card = heading.closest('section');
    const logo = screen.getByAltText('Contawave');
    expect(card).not.toBeNull();
    expect(card).not.toContainElement(logo);

    expect(screen.getByRole('link', { name: '¿Olvidaste tu contraseña?' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );
    expect(screen.getByRole('link', { name: 'Crear cuenta' })).toHaveAttribute('href', '/signup');
    expect(screen.getByTestId('mock-google-section')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: ' ana@example.com ' },
    });
    fireEvent.change(screen.getByLabelText('Contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Ingresar' }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith('ana@example.com', 'secret123');
      expect(mockReplace).toHaveBeenCalledWith('/dashboard');
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
  });

  it('renders signup page in Spanish with validation and submits registration', async () => {
    mockSignup.mockResolvedValue({
      id: 'u-2',
      fullName: 'Juan Pérez',
      email: 'juan@example.com',
      isOnboarded: false,
      hasPassword: true,
    });

    render(<SignupPage />);

    const heading = screen.getByRole('heading', { name: 'Crear cuenta' });
    const card = heading.closest('section');
    const logo = screen.getByAltText('Contawave');
    expect(card).not.toBeNull();
    expect(card).not.toContainElement(logo);

    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute('href', '/login');
    expect(screen.getByTestId('mock-google-section')).toBeInTheDocument();

    const submitButton = screen.getByRole('button', { name: 'Crear cuenta' });
    expect(submitButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Nombre completo'), {
      target: { value: ' Juan Pérez ' },
    });
    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: ' juan@example.com ' },
    });
    fireEvent.change(screen.getByLabelText('Contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.change(screen.getByLabelText('Confirmar contraseña'), {
      target: { value: 'different' },
    });
    expect(screen.getByText('Las contraseñas no coinciden')).toBeInTheDocument();
    expect(submitButton).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Confirmar contraseña'), {
      target: { value: 'secret123' },
    });
    expect(submitButton).toBeEnabled();
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(mockSignup).toHaveBeenCalledWith('Juan Pérez', 'juan@example.com', 'secret123');
      expect(mockReplace).toHaveBeenCalledWith('/onboarding');
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
  });
});
