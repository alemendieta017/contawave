import React from 'react';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { authService } from '../services/auth.service';
import RootLayout, { metadata } from '../app/layout';
import DashboardPage from '../app/dashboard/page';
import OnboardingPage from '../app/onboarding/page';
import ForgotPasswordPage from '../app/forgot-password/page';
import ResetPasswordPage from '../app/reset-password/page';
import BudgetsLayout from '../app/budgets/layout';
import BudgetsRootPage from '../app/budgets/page';
import CompromisosRedirectPage from '../app/compromisos/page';
import NuevoCompromisoRedirectPage from '../app/compromisos/nuevo/page';
import PrestamosRedirectPage from '../app/prestamos/page';
import PrestamosNuevoRedirectPage from '../app/prestamos/nuevo/page';
import TarjetasRedirectPage from '../app/tarjetas/page';
import TarjetaDetailRedirectPage from '../app/tarjetas/[id]/page';
import TarjetaCuotaRedirectPage from '../app/tarjetas/[id]/cuotas/[planId]/page';
import TarjetasExtractosRedirectPage from '../app/tarjetas/[id]/extractos/[period]/page';

const mockRedirect = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
let mockSearchParams = new URLSearchParams();

jest.mock('../app/globals.css', () => ({}));

jest.mock('next/font/google', () => ({
  Plus_Jakarta_Sans: () => ({
    className: 'font-jakarta',
    variable: '--font-plus-jakarta-sans',
  }),
}));

jest.mock('next/navigation', () => ({
  redirect: (...args: unknown[]) => mockRedirect(...args),
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  useParams: () => mockParams,
  useSearchParams: () => mockSearchParams,
}));

jest.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="auth-provider">{children}</div>
  ),
}));

jest.mock('../lib/theme-context', () => ({
  ThemeProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="theme-provider">{children}</div>
  ),
}));

jest.mock('../lib/search-context', () => ({
  SearchProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="search-provider">{children}</div>
  ),
}));

jest.mock('../components/MainLayout', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="main-layout">{children}</div>
  ),
}));

jest.mock('../components/dashboard/DashboardBentoView', () => ({
  __esModule: true,
  default: () => <div data-testid="dashboard-bento-view">Dashboard Bento</div>,
}));

jest.mock('../components/onboarding/OnboardingWizard', () => ({
  __esModule: true,
  default: () => <div data-testid="onboarding-wizard">Onboarding Wizard</div>,
}));

jest.mock('../services/auth.service', () => ({
  authService: {
    forgotPassword: jest.fn(),
    resetPassword: jest.fn(),
  },
}));

const mockedAuthService = authService as jest.Mocked<typeof authService>;

describe('RootLayout and Shell Pages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockSearchParams = new URLSearchParams();
  });

  it('exports metadata and wraps children in application providers', () => {
    expect(metadata).toEqual({
      title: 'Contawave',
      description: 'Sistema de gestión contable con partida doble',
      icons: {
        icon: '/brand/contawave_logo_only.png',
      },
    });

    const element = RootLayout({ children: <span>App Content</span> });
    expect(element.type).toBe('html');
    expect(element.props.lang).toBe('es');
    expect(element.props.className).toBe('--font-plus-jakarta-sans');

    const bodyElement = element.props.children as React.ReactElement<{
      className: string;
      children: React.ReactNode;
    }>;
    expect(bodyElement.type).toBe('body');
    expect(bodyElement.props.className).toContain('font-jakarta');
    expect(bodyElement.props.className).toContain('antialiased');

    render(<>{bodyElement.props.children}</>);

    expect(screen.getByTestId('auth-provider')).toBeInTheDocument();
    expect(screen.getByTestId('theme-provider')).toBeInTheDocument();
    expect(screen.getByTestId('search-provider')).toBeInTheDocument();
    expect(screen.getByTestId('main-layout')).toBeInTheDocument();
    expect(screen.getByText('App Content')).toBeInTheDocument();
  });

  it('renders DashboardPage with DashboardBentoView', () => {
    render(<DashboardPage />);
    expect(screen.getByTestId('dashboard-bento-view')).toBeInTheDocument();
  });

  it('renders OnboardingPage with OnboardingWizard', () => {
    render(<OnboardingPage />);
    expect(screen.getByTestId('onboarding-wizard')).toBeInTheDocument();
  });

  it('renders BudgetsLayout children', () => {
    render(
      <BudgetsLayout>
        <div>Budgets Child</div>
      </BudgetsLayout>,
    );
    expect(screen.getByText('Budgets Child')).toBeInTheDocument();
  });
});

describe('ForgotPasswordPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('disables submit for blank email and ignores empty submit event', () => {
    render(<ForgotPasswordPage />);

    const submitButton = screen.getByRole('button', { name: 'Enviar enlace' });
    const emailInput = screen.getByLabelText('Correo electrónico');
    expect(submitButton).toBeDisabled();

    fireEvent.change(emailInput, { target: { value: '   ' } });
    expect(submitButton).toBeDisabled();

    const form = emailInput.closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(mockedAuthService.forgotPassword).not.toHaveBeenCalled();

    expect(screen.getByRole('link', { name: '← Volver a iniciar sesión' })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('submits trimmed email and displays custom success message', async () => {
    mockedAuthService.forgotPassword.mockResolvedValue({ message: 'Enlace enviado con éxito.' });

    render(<ForgotPasswordPage />);

    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: '  ana@example.com  ' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }));

    await waitFor(() => {
      expect(mockedAuthService.forgotPassword).toHaveBeenCalledWith({ email: 'ana@example.com' });
      expect(screen.getByRole('status')).toHaveTextContent('Enlace enviado con éxito.');
    });

    expect(screen.queryByRole('button', { name: 'Enviar enlace' })).not.toBeInTheDocument();
  });

  it('displays fallback success message when API returns empty message', async () => {
    mockedAuthService.forgotPassword.mockResolvedValue({ message: '' });

    render(<ForgotPasswordPage />);

    fireEvent.change(screen.getByLabelText('Correo electrónico'), {
      target: { value: 'ana@example.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Si el correo está registrado, te enviamos un enlace de recuperación.',
      );
    });
  });

  it('shows Error message and fallback error message on failure', async () => {
    mockedAuthService.forgotPassword.mockRejectedValueOnce(new Error('Servicio no disponible'));

    render(<ForgotPasswordPage />);

    const emailInput = screen.getByLabelText('Correo electrónico');
    fireEvent.change(emailInput, { target: { value: 'ana@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Servicio no disponible');
    });

    mockedAuthService.forgotPassword.mockRejectedValueOnce('unknown failure');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Ocurrió un error al solicitar el enlace de recuperación.',
      );
    });
  });
});

describe('ResetPasswordPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchParams = new URLSearchParams();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows error and disables submit when token is missing', () => {
    render(<ResetPasswordPage />);

    expect(screen.getByRole('alert')).toHaveTextContent(
      'El enlace de recuperación no es válido o está incompleto.',
    );

    fireEvent.change(screen.getByLabelText('Nueva contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.change(screen.getByLabelText('Confirmar contraseña'), {
      target: { value: 'secret123' },
    });

    const submitButton = screen.getByRole('button', { name: 'Guardar contraseña' });
    expect(submitButton).toBeDisabled();

    const form = submitButton.closest('form');
    expect(form).not.toBeNull();
    fireEvent.submit(form!);
    expect(mockedAuthService.resetPassword).not.toHaveBeenCalled();
  });

  it('validates password rules and mismatch before enabling submit', () => {
    mockSearchParams = new URLSearchParams('token=valid-token');
    render(<ResetPasswordPage />);

    const newPasswordInput = screen.getByLabelText('Nueva contraseña');
    const confirmInput = screen.getByLabelText('Confirmar contraseña');
    const submitButton = screen.getByRole('button', { name: 'Guardar contraseña' });

    fireEvent.change(newPasswordInput, { target: { value: '123' } });
    expect(screen.getByText('Requisitos de contraseña')).toBeInTheDocument();
    expect(screen.getByText('Al menos 6 caracteres')).toBeInTheDocument();
    expect(screen.getByText('○')).toBeInTheDocument();
    expect(submitButton).toBeDisabled();

    fireEvent.change(newPasswordInput, { target: { value: 'secret123' } });
    expect(screen.getByText('✓')).toBeInTheDocument();

    fireEvent.change(confirmInput, { target: { value: 'different123' } });
    expect(screen.getByText('Las contraseñas no coinciden')).toBeInTheDocument();
    expect(submitButton).toBeDisabled();

    fireEvent.change(confirmInput, { target: { value: 'secret123' } });
    expect(submitButton).toBeEnabled();
  });

  it('submits new password, shows success message, and redirects to login', async () => {
    jest.useFakeTimers();
    mockSearchParams = new URLSearchParams('token=valid-token');
    mockedAuthService.resetPassword.mockResolvedValue({ message: 'Clave actualizada.' });

    render(<ResetPasswordPage />);

    fireEvent.change(screen.getByLabelText('Nueva contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.change(screen.getByLabelText('Confirmar contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    await waitFor(() => {
      expect(mockedAuthService.resetPassword).toHaveBeenCalledWith({
        token: 'valid-token',
        newPassword: 'secret123',
      });
      expect(screen.getByRole('status')).toHaveTextContent('Clave actualizada.');
    });

    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(mockPush).toHaveBeenCalledWith('/login');
  });

  it('shows fallback success message when API returns empty message', async () => {
    mockSearchParams = new URLSearchParams('token=valid-token');
    mockedAuthService.resetPassword.mockResolvedValue({ message: '' });

    render(<ResetPasswordPage />);

    fireEvent.change(screen.getByLabelText('Nueva contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.change(screen.getByLabelText('Confirmar contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        'Contraseña actualizada. Redirigiendo a inicio de sesión...',
      );
    });
  });

  it('shows Error message and fallback error message on failure', async () => {
    mockSearchParams = new URLSearchParams('token=expired-token');
    mockedAuthService.resetPassword.mockRejectedValueOnce(new Error('Token vencido'));

    render(<ResetPasswordPage />);

    fireEvent.change(screen.getByLabelText('Nueva contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.change(screen.getByLabelText('Confirmar contraseña'), {
      target: { value: 'secret123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Token vencido');
    });

    mockedAuthService.resetPassword.mockRejectedValueOnce('unknown error');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar contraseña' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'No se pudo restablecer la contraseña. El enlace puede haber vencido.',
      );
    });
  });
});

describe('Redirect and Spanish Alias Pages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockSearchParams = new URLSearchParams();
  });

  it.each([
    ['budgets root', () => BudgetsRootPage(), '/budgets/matrix'],
    ['compromisos', () => CompromisosRedirectPage(), '/commitments'],
    ['compromisos/nuevo', () => NuevoCompromisoRedirectPage(), '/commitments/new'],
    ['prestamos', () => PrestamosRedirectPage(), '/loans'],
    ['prestamos/nuevo', () => PrestamosNuevoRedirectPage(), '/loans/new'],
    ['tarjetas', () => TarjetasRedirectPage(), '/credit-cards'],
  ])('redirects %s to %s', (_label, renderFn, expectedTarget) => {
    renderFn();
    expect(mockRedirect).toHaveBeenCalledWith(expectedTarget);
  });

  it('redirects async tarjetas/[id] and tarjetas/[id]/cuotas/[planId] routes', async () => {
    await TarjetaDetailRedirectPage({ params: Promise.resolve({ id: 'card-1' }) });
    expect(mockRedirect).toHaveBeenCalledWith('/credit-cards/card-1');

    await TarjetaCuotaRedirectPage({
      params: Promise.resolve({ id: 'card-1', planId: 'plan-9' }),
    });
    expect(mockRedirect).toHaveBeenCalledWith('/credit-cards/card-1/installments/plan-9');
  });

  it('redirects tarjetas/[id]/extractos/[period] with and without query params', () => {
    mockParams = { id: 'card-1', period: '2026-03' };
    mockSearchParams = new URLSearchParams();
    const { rerender } = render(<TarjetasExtractosRedirectPage />);
    expect(mockReplace).toHaveBeenCalledWith('/credit-cards/card-1/statements/2026-03');

    mockSearchParams = new URLSearchParams('mode=sequential&openAdjust=true');
    rerender(<TarjetasExtractosRedirectPage />);
    expect(mockReplace).toHaveBeenCalledWith(
      '/credit-cards/card-1/statements/2026-03?mode=sequential&openAdjust=true',
    );
  });
});
