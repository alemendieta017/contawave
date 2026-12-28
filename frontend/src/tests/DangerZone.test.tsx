import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import DangerZoneSection from '../components/settings/DangerZoneSection';
import FactoryResetModal from '../components/settings/FactoryResetModal';
import DeleteAccountModal from '../components/settings/DeleteAccountModal';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import {
  FACTORY_RESET_PHRASE,
  DELETE_ACCOUNT_PHRASE,
  AuthErrorCode,
} from '@sistema-contable/shared';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../components/auth/GoogleSignInButton', () => {
  return function MockGoogleSignInButton({
    onCredential,
  }: {
    onCredential: (idToken: string) => void;
  }) {
    return (
      <button type="button" onClick={() => onCredential('mock-google-reauth-token')}>
        Verificar con Google
      </button>
    );
  };
});

jest.mock('../services/api', () => ({
  api: {
    dangerZone: {
      resetData: jest.fn(),
      deleteAccount: jest.fn(),
    },
    auth: {
      logout: jest.fn(),
    },
  },
}));

describe('DangerZone Components', () => {
  const mockRefreshUser = jest.fn();
  const mockLogout = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockRefreshUser.mockResolvedValue(undefined);
    mockLogout.mockResolvedValue(undefined);
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'user-1',
        fullName: 'Juan Pérez',
        email: 'juan@example.com',
        hasPassword: true,
        isOnboarded: true,
      },
      refreshUser: mockRefreshUser,
      logout: mockLogout,
    });
  });

  describe('DangerZoneSection', () => {
    test('renders danger zone section with both action cards', () => {
      render(<DangerZoneSection />);

      expect(screen.getByText(/Zona de Peligro/i)).toBeInTheDocument();
      expect(screen.getByText(/Restablecer datos de fábrica/i)).toBeInTheDocument();
      expect(screen.getByText(/Eliminar cuenta permanentemente/i)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Restablecer Datos/i })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /Eliminar Cuenta/i })).toBeInTheDocument();
    });

    test('opens FactoryResetModal when clicking Restablecer Datos button', () => {
      render(<DangerZoneSection />);

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Restablecer Datos/i }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByPlaceholderText(FACTORY_RESET_PHRASE)).toBeInTheDocument();
    });

    test('opens DeleteAccountModal when clicking Eliminar Cuenta button', () => {
      render(<DangerZoneSection />);

      fireEvent.click(screen.getByRole('button', { name: /Eliminar Cuenta/i }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByPlaceholderText(DELETE_ACCOUNT_PHRASE)).toBeInTheDocument();
    });
  });

  describe('FactoryResetModal (US2)', () => {
    test('disables confirm button until exact phrase and password are entered', () => {
      render(<FactoryResetModal isOpen={true} onClose={jest.fn()} onSuccess={jest.fn()} />);

      const submitButton = screen.getByRole('button', { name: /^Restablecer Datos$/i });
      expect(submitButton).toBeDisabled();

      const phraseInput = screen.getByPlaceholderText(FACTORY_RESET_PHRASE);
      const passwordInput = screen.getByPlaceholderText('••••••••');

      fireEvent.change(phraseInput, { target: { value: 'RESTABLECER' } });
      fireEvent.change(passwordInput, { target: { value: 'password123' } });
      expect(submitButton).toBeDisabled();

      fireEvent.change(phraseInput, { target: { value: FACTORY_RESET_PHRASE } });
      fireEvent.change(passwordInput, { target: { value: '' } });
      expect(submitButton).toBeDisabled();

      fireEvent.change(passwordInput, { target: { value: 'secretPassword' } });
      expect(submitButton).not.toBeDisabled();
    });

    test('successfully submits factory reset, refreshes user, calls onSuccess, and redirects to /onboarding', async () => {
      const onSuccessMock = jest.fn();
      const onCloseMock = jest.fn();
      (api.dangerZone.resetData as jest.Mock).mockResolvedValue({
        success: true,
        message: 'Datos contables restablecidos de fábrica con éxito.',
      });

      render(<FactoryResetModal isOpen={true} onClose={onCloseMock} onSuccess={onSuccessMock} />);

      fireEvent.change(screen.getByPlaceholderText(FACTORY_RESET_PHRASE), {
        target: { value: FACTORY_RESET_PHRASE },
      });
      fireEvent.change(screen.getByPlaceholderText('••••••••'), {
        target: { value: 'correctPass' },
      });

      fireEvent.click(screen.getByRole('button', { name: /^Restablecer Datos$/i }));

      await waitFor(() => {
        expect(api.dangerZone.resetData).toHaveBeenCalledWith({
          confirmationPhrase: FACTORY_RESET_PHRASE,
          currentPassword: 'correctPass',
        });
        expect(mockRefreshUser).toHaveBeenCalledTimes(1);
        expect(onSuccessMock).toHaveBeenCalledWith(
          'Datos contables restablecidos de fábrica con éxito.',
        );
        expect(onCloseMock).toHaveBeenCalled();
        expect(mockPush).toHaveBeenCalledWith('/onboarding');
      });
    });

    test('supports Google re-auth for passwordless users in FactoryResetModal', async () => {
      (useAuth as jest.Mock).mockReturnValue({
        user: {
          id: 'google-user-1',
          fullName: 'Google User',
          email: 'google@example.com',
          hasPassword: false,
          isOnboarded: true,
        },
        refreshUser: mockRefreshUser,
        logout: mockLogout,
      });
      (api.dangerZone.resetData as jest.Mock).mockResolvedValue({
        success: true,
        message: 'Datos contables restablecidos de fábrica con éxito.',
      });

      render(<FactoryResetModal isOpen={true} onClose={jest.fn()} onSuccess={jest.fn()} />);

      expect(screen.queryByPlaceholderText('••••••••')).not.toBeInTheDocument();
      fireEvent.change(screen.getByPlaceholderText(FACTORY_RESET_PHRASE), {
        target: { value: FACTORY_RESET_PHRASE },
      });

      const submitButton = screen.getByRole('button', { name: /^Restablecer Datos$/i });
      expect(submitButton).toBeDisabled();

      fireEvent.click(screen.getByRole('button', { name: /Verificar con Google/i }));
      expect(screen.getByText(/Reautenticación con Google lista/i)).toBeInTheDocument();
      expect(submitButton).not.toBeDisabled();

      fireEvent.click(submitButton);

      await waitFor(() => {
        expect(api.dangerZone.resetData).toHaveBeenCalledWith({
          confirmationPhrase: FACTORY_RESET_PHRASE,
          googleIdToken: 'mock-google-reauth-token',
        });
        expect(mockRefreshUser).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith('/onboarding');
      });
    });

    test('displays error message when password is wrong', async () => {
      const error = Object.assign(new Error('Unauthorized'), {
        status: 401,
        code: AuthErrorCode.INVALID_CURRENT_PASSWORD,
      });
      (api.dangerZone.resetData as jest.Mock).mockRejectedValue(error);

      render(<FactoryResetModal isOpen={true} onClose={jest.fn()} onSuccess={jest.fn()} />);

      fireEvent.change(screen.getByPlaceholderText(FACTORY_RESET_PHRASE), {
        target: { value: FACTORY_RESET_PHRASE },
      });
      fireEvent.change(screen.getByPlaceholderText('••••••••'), {
        target: { value: 'wrongPass' },
      });

      fireEvent.click(screen.getByRole('button', { name: /^Restablecer Datos$/i }));

      await waitFor(() => {
        expect(screen.getByText(/Contraseña actual incorrecta/i)).toBeInTheDocument();
      });
    });
  });

  describe('DeleteAccountModal (US3)', () => {
    test('disables confirm button until exact delete phrase and password are typed', () => {
      render(<DeleteAccountModal isOpen={true} onClose={jest.fn()} />);

      const submitButton = screen.getByRole('button', { name: /Eliminar Cuenta Definitivamente/i });
      expect(submitButton).toBeDisabled();

      const phraseInput = screen.getByPlaceholderText(DELETE_ACCOUNT_PHRASE);
      const passwordInput = screen.getByPlaceholderText('••••••••');

      fireEvent.change(phraseInput, { target: { value: 'ELIMINAR' } });
      fireEvent.change(passwordInput, { target: { value: 'password123' } });
      expect(submitButton).toBeDisabled();

      fireEvent.change(phraseInput, { target: { value: DELETE_ACCOUNT_PHRASE } });
      fireEvent.change(passwordInput, { target: { value: 'mypassword' } });
      expect(submitButton).not.toBeDisabled();
    });

    test('successfully calls deleteAccount, logs out via AuthContext, and redirects to /login', async () => {
      const onCloseMock = jest.fn();
      (api.dangerZone.deleteAccount as jest.Mock).mockResolvedValue({
        success: true,
        message: 'Cuenta eliminada con éxito',
      });

      render(<DeleteAccountModal isOpen={true} onClose={onCloseMock} />);

      fireEvent.change(screen.getByPlaceholderText(DELETE_ACCOUNT_PHRASE), {
        target: { value: DELETE_ACCOUNT_PHRASE },
      });
      fireEvent.change(screen.getByPlaceholderText('••••••••'), {
        target: { value: 'validPassword' },
      });

      fireEvent.click(screen.getByRole('button', { name: /Eliminar Cuenta Definitivamente/i }));

      await waitFor(() => {
        expect(api.dangerZone.deleteAccount).toHaveBeenCalledWith({
          confirmationPhrase: DELETE_ACCOUNT_PHRASE,
          currentPassword: 'validPassword',
        });
        expect(mockLogout).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith('/login');
      });
    });

    test('supports Google re-auth for passwordless users in DeleteAccountModal', async () => {
      (useAuth as jest.Mock).mockReturnValue({
        user: {
          id: 'google-user-1',
          fullName: 'Google User',
          email: 'google@example.com',
          hasPassword: false,
          isOnboarded: true,
        },
        refreshUser: mockRefreshUser,
        logout: mockLogout,
      });
      (api.dangerZone.deleteAccount as jest.Mock).mockResolvedValue({
        success: true,
        message: 'Cuenta eliminada con éxito',
      });

      render(<DeleteAccountModal isOpen={true} onClose={jest.fn()} />);

      expect(screen.queryByPlaceholderText('••••••••')).not.toBeInTheDocument();
      fireEvent.change(screen.getByPlaceholderText(DELETE_ACCOUNT_PHRASE), {
        target: { value: DELETE_ACCOUNT_PHRASE },
      });

      fireEvent.click(screen.getByRole('button', { name: /Verificar con Google/i }));
      fireEvent.click(screen.getByRole('button', { name: /Eliminar Cuenta Definitivamente/i }));

      await waitFor(() => {
        expect(api.dangerZone.deleteAccount).toHaveBeenCalledWith({
          confirmationPhrase: DELETE_ACCOUNT_PHRASE,
          googleIdToken: 'mock-google-reauth-token',
        });
        expect(mockLogout).toHaveBeenCalledTimes(1);
        expect(mockPush).toHaveBeenCalledWith('/login');
      });
    });

    test('displays error message when password fails in DeleteAccountModal', async () => {
      const error = Object.assign(new Error('Unauthorized'), {
        status: 401,
        code: AuthErrorCode.INVALID_CURRENT_PASSWORD,
      });
      (api.dangerZone.deleteAccount as jest.Mock).mockRejectedValue(error);

      render(<DeleteAccountModal isOpen={true} onClose={jest.fn()} />);

      fireEvent.change(screen.getByPlaceholderText(DELETE_ACCOUNT_PHRASE), {
        target: { value: DELETE_ACCOUNT_PHRASE },
      });
      fireEvent.change(screen.getByPlaceholderText('••••••••'), {
        target: { value: 'badPassword' },
      });

      fireEvent.click(screen.getByRole('button', { name: /Eliminar Cuenta Definitivamente/i }));

      await waitFor(() => {
        expect(screen.getByText(/Contraseña actual incorrecta/i)).toBeInTheDocument();
      });
    });
  });
});
