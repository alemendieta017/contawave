'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { UserProfile } from '@sistema-contable/shared';
import { authService } from '@/services/auth.service';
import { getAccessToken, setAccessToken, setSessionCallbacks } from '@/services/api';

interface AuthContextType {
  user: UserProfile | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  loginWithGoogle: (idToken: string) => Promise<UserProfile>;
  signup: (fullName: string, email: string, password: string) => Promise<UserProfile>;
  setPassword: (newPassword: string) => Promise<void>;
  logout: () => Promise<void>;
  logoutAll: () => Promise<void>;
  refreshUser: () => Promise<void>;
  setUserProfile: (user: UserProfile | null) => void;
  postOnboardingTarget: string | null;
  completeOnboarding: (user: UserProfile, targetRoute: string) => void;
  clearPostOnboardingTarget: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [postOnboardingTarget, setPostOnboardingTarget] = useState<string | null>(null);

  const refreshUser = useCallback(async () => {
    try {
      const currentToken = getAccessToken();
      if (currentToken) {
        setToken(currentToken);
        const userProfile = await authService.me();
        setUser(userProfile);
      } else {
        const session = await authService.refresh();
        if (session?.access_token) {
          setToken(session.access_token);
          setUser(session.user);
        } else {
          setUser(null);
          setToken(null);
        }
      }
    } catch {
      setAccessToken(null);
      setUser(null);
      setToken(null);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    setSessionCallbacks({
      onRefreshed: (session) => {
        setToken(session.access_token);
        setUser(session.user);
      },
      onExpired: () => {
        setUser(null);
        setToken(null);
      },
    });

    void refreshUser();

    return () => {
      setSessionCallbacks({});
    };
  }, [refreshUser]);

  const login = async (email: string, password: string): Promise<UserProfile> => {
    setIsLoading(true);
    try {
      const res = await authService.login({ email, password });
      setToken(res.access_token);
      setUser(res.user);
      return res.user;
    } finally {
      setIsLoading(false);
    }
  };

  const loginWithGoogle = async (idToken: string): Promise<UserProfile> => {
    setIsLoading(true);
    try {
      const res = await authService.google(idToken);
      setToken(res.access_token);
      setUser(res.user);
      return res.user;
    } finally {
      setIsLoading(false);
    }
  };

  const signup = async (
    fullName: string,
    email: string,
    password: string,
  ): Promise<UserProfile> => {
    setIsLoading(true);
    try {
      const res = await authService.register({ fullName, email, password });
      setToken(res.access_token);
      setUser(res.user);
      return res.user;
    } finally {
      setIsLoading(false);
    }
  };

  const setPassword = async (newPassword: string) => {
    await authService.setPassword({ newPassword });
    await refreshUser();
  };

  const logout = async () => {
    try {
      await authService.logout();
    } finally {
      setUser(null);
      setToken(null);
    }
  };

  const logoutAll = async () => {
    try {
      await authService.logoutAll();
    } finally {
      setUser(null);
      setToken(null);
    }
  };

  const setUserProfile = useCallback((nextUser: UserProfile | null) => {
    setUser(nextUser);
  }, []);

  const completeOnboarding = useCallback((nextUser: UserProfile, targetRoute: string) => {
    setPostOnboardingTarget(targetRoute);
    setUser(nextUser);
  }, []);

  const clearPostOnboardingTarget = useCallback(() => {
    setPostOnboardingTarget(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: !!user,
        isLoading,
        login,
        loginWithGoogle,
        signup,
        setPassword,
        logout,
        logoutAll,
        refreshUser,
        setUserProfile,
        postOnboardingTarget,
        completeOnboarding,
        clearPostOnboardingTarget,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
