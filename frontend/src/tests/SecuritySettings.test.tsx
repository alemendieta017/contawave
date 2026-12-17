import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SecuritySettings from '../components/SecuritySettings';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../services/api', () => ({
  api: {
    auth: {
      changePassword: jest.fn(),
      setPassword: jest.fn(),
    },
  },
}));

describe('SecuritySettings', () => {
  const mockLogoutAll = jest.fn();
  const mockRefreshUser = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    mockLogoutAll.mockResolvedValue(undefined);
    mockRefreshUser.mockResolvedValue(undefined);
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'user-1',
        fullName: 'Juan Pérez',
        email: 'juan@example.com',
        hasPassword: true,
        isOnboarded: true,
      },
      logoutAll: mockLogoutAll,
      refreshUser: mockRefreshUser,
    });
  });

  test('calls real api.auth.changePassword when user has a local password', async () => {
    (api.auth.changePassword as jest.Mock).mockResolvedValue({
      message: 'Password updated successfully',
    });

    render(<SecuritySettings />);

    fireEvent.change(screen.getByLabelText(/Contraseña Actual/i), {
      target: { value: 'OldPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/Nueva Contraseña/i), {
      target: { value: 'NewPass456!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirmar Contraseña/i), {
      target: { value: 'NewPass456!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /^Actualizar$/i }));

    await waitFor(() => {
      expect(api.auth.changePassword).toHaveBeenCalledWith({
        currentPassword: 'OldPass123!',
        newPassword: 'NewPass456!',
      });
      expect(screen.getByText(/Password updated successfully/i)).toBeInTheDocument();
    });
  });

  test('hides current password and calls api.auth.setPassword + refreshUser for passwordless Google users', async () => {
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'google-user-1',
        fullName: 'Google User',
        email: 'google@example.com',
        hasPassword: false,
        isOnboarded: true,
      },
      logoutAll: mockLogoutAll,
      refreshUser: mockRefreshUser,
    });
    (api.auth.setPassword as jest.Mock).mockResolvedValue({
      message: 'Password set successfully',
    });

    render(<SecuritySettings />);

    expect(screen.getByText(/Establecer contraseña local/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Contraseña Actual/i)).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Nueva Contraseña/i), {
      target: { value: 'FirstLocalPass123!' },
    });
    fireEvent.change(screen.getByLabelText(/Confirmar Contraseña/i), {
      target: { value: 'FirstLocalPass123!' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Establecer contraseña/i }));

    await waitFor(() => {
      expect(api.auth.setPassword).toHaveBeenCalledWith({
        newPassword: 'FirstLocalPass123!',
      });
      expect(mockRefreshUser).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Password set successfully/i)).toBeInTheDocument();
    });
  });

  test('revokes all active sessions and navigates to /login when clicking logout all', async () => {
    render(<SecuritySettings />);

    fireEvent.click(
      screen.getByRole('button', { name: /Cerrar sesión en todos los dispositivos/i }),
    );

    await waitFor(() => {
      expect(mockLogoutAll).toHaveBeenCalledTimes(1);
      expect(mockPush).toHaveBeenCalledWith('/login');
    });
  });
});
