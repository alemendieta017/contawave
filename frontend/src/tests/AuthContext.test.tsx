import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { authService } from '../services/auth.service';
import { getAccessToken, setAccessToken, setSessionCallbacks } from '../services/api';
import type { AuthResponse, UserProfile } from '@sistema-contable/shared';

jest.mock('../services/auth.service', () => ({
  authService: {
    register: jest.fn(),
    login: jest.fn(),
    google: jest.fn(),
    refresh: jest.fn(),
    me: jest.fn(),
    setPassword: jest.fn(),
    logout: jest.fn(),
    logoutAll: jest.fn(),
  },
}));

const mockUser: UserProfile = {
  id: 'user-1',
  fullName: 'Ada Lovelace',
  email: 'ada@example.com',
  isOnboarded: true,
  hasPassword: true,
};

const mockSession: AuthResponse = {
  access_token: 'session-token-1',
  user: mockUser,
};

function wrapper({ children }: { children: React.ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}

describe('AuthContext', () => {
  const mockedAuthService = authService as jest.Mocked<typeof authService>;

  beforeEach(() => {
    jest.clearAllMocks();
    setAccessToken(null);
    setSessionCallbacks({});
    mockedAuthService.refresh.mockResolvedValue(null);
  });

  it('throws when useAuth is used outside AuthProvider', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => renderHook(() => useAuth())).toThrow(
      'useAuth must be used within an AuthProvider',
    );
    consoleError.mockRestore();
  });

  it('restores session via refresh on initial mount when no memory token exists', async () => {
    mockedAuthService.refresh.mockResolvedValueOnce(mockSession);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(result.current.isAuthenticated).toBe(true);
    expect(result.current.user).toEqual(mockUser);
    expect(result.current.token).toBe('session-token-1');
  });

  it('loads profile via authService.me when memory token already exists', async () => {
    setAccessToken('existing-token');
    mockedAuthService.me.mockResolvedValueOnce(mockUser);

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(mockedAuthService.me).toHaveBeenCalledTimes(1);
    expect(result.current.token).toBe('existing-token');
    expect(result.current.user).toEqual(mockUser);
  });

  it('clears session and memory token when initial refreshUser throws', async () => {
    setAccessToken('stale-token');
    mockedAuthService.me.mockRejectedValueOnce(new Error('Unauthorized'));

    const { result } = renderHook(() => useAuth(), { wrapper });

    await waitFor(() => expect(result.current.isLoading).toBe(false));

    expect(getAccessToken()).toBeNull();
    expect(result.current.user).toBeNull();
    expect(result.current.token).toBeNull();
    expect(result.current.isAuthenticated).toBe(false);
  });

  it('handles login, loginWithGoogle, signup, setPassword, logout, and logoutAll', async () => {
    mockedAuthService.login.mockResolvedValueOnce(mockSession);
    mockedAuthService.google.mockResolvedValueOnce({
      access_token: 'google-tok',
      user: { ...mockUser, fullName: 'Google User' },
    });
    mockedAuthService.register.mockResolvedValueOnce({
      access_token: 'signup-tok',
      user: { ...mockUser, fullName: 'New User' },
    });
    mockedAuthService.setPassword.mockResolvedValueOnce({ message: 'ok' });
    mockedAuthService.logout.mockResolvedValueOnce(undefined);
    mockedAuthService.logoutAll.mockResolvedValueOnce({ success: true });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    await act(async () => {
      const user = await result.current.login('ada@example.com', 'Password123!');
      expect(user).toEqual(mockUser);
    });
    expect(result.current.token).toBe('session-token-1');

    await act(async () => {
      const user = await result.current.loginWithGoogle('id-tok');
      expect(user.fullName).toBe('Google User');
    });
    expect(result.current.token).toBe('google-tok');

    await act(async () => {
      const user = await result.current.signup('New User', 'new@example.com', 'Password123!');
      expect(user.fullName).toBe('New User');
    });
    expect(result.current.token).toBe('signup-tok');

    await act(async () => {
      await result.current.setPassword('NewPassword123!');
    });
    expect(mockedAuthService.setPassword).toHaveBeenCalledWith({
      newPassword: 'NewPassword123!',
    });

    await act(async () => {
      await result.current.logout();
    });
    expect(result.current.user).toBeNull();
    expect(result.current.token).toBeNull();

    await act(async () => {
      await result.current.logoutAll();
    });
    expect(mockedAuthService.logoutAll).toHaveBeenCalledTimes(1);
    expect(result.current.isAuthenticated).toBe(false);
  });

  it('supports setUserProfile, completeOnboarding, and clearPostOnboardingTarget', async () => {
    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => {
      result.current.setUserProfile(mockUser);
    });
    expect(result.current.user).toEqual(mockUser);

    act(() => {
      result.current.completeOnboarding({ ...mockUser, isOnboarded: true }, '/dashboard');
    });
    expect(result.current.postOnboardingTarget).toBe('/dashboard');

    act(() => {
      result.current.clearPostOnboardingTarget();
    });
    expect(result.current.postOnboardingTarget).toBeNull();
  });

  it('updates state when session callbacks onRefreshed and onExpired fire', async () => {
    let capturedCallbacks: Parameters<typeof setSessionCallbacks>[0] = {};
    jest.spyOn(await import('../services/api'), 'setSessionCallbacks').mockImplementation((cb) => {
      capturedCallbacks = cb;
    });

    const { result } = renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));

    act(() => {
      capturedCallbacks.onRefreshed?.(mockSession);
    });
    expect(result.current.token).toBe('session-token-1');
    expect(result.current.user).toEqual(mockUser);

    act(() => {
      capturedCallbacks.onExpired?.();
    });
    expect(result.current.token).toBeNull();
    expect(result.current.user).toBeNull();
  });
});
