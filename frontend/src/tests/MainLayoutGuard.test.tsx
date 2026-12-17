import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import MainLayout from '../components/MainLayout';
import { useAuth } from '../context/AuthContext';
import { usePathname } from 'next/navigation';

const mockReplace = jest.fn();

jest.mock('next/navigation', () => ({
  usePathname: jest.fn(),
  useRouter: () => ({
    replace: mockReplace,
    push: jest.fn(),
  }),
}));

jest.mock('../context/AuthContext', () => ({
  useAuth: jest.fn(),
}));

jest.mock('../components/Sidebar', () => {
  return function MockSidebar() {
    return <aside data-testid="mock-sidebar">Sidebar</aside>;
  };
});

jest.mock('../components/Header', () => {
  return function MockHeader() {
    return <header data-testid="mock-header">Header</header>;
  };
});

jest.mock('../components/BottomNav', () => {
  return function MockBottomNav() {
    return <nav data-testid="mock-bottom-nav">BottomNav</nav>;
  };
});

jest.mock('../components/FloatingActionButton', () => {
  return function MockFab() {
    return <button data-testid="mock-fab">FAB</button>;
  };
});

describe('MainLayout Route Guard', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('redirects unauthenticated users from protected routes to /login', async () => {
    (usePathname as jest.Mock).mockReturnValue('/transactions');
    (useAuth as jest.Mock).mockReturnValue({
      user: null,
      isAuthenticated: false,
      isLoading: false,
    });

    render(
      <MainLayout>
        <div>Protected Content</div>
      </MainLayout>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
    expect(screen.queryByText('Protected Content')).not.toBeInTheDocument();
  });

  test('redirects authenticated user with isOnboarded: false from protected routes to /onboarding', async () => {
    (usePathname as jest.Mock).mockReturnValue('/transactions');
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'u-1',
        fullName: 'Ana',
        email: 'ana@example.com',
        isOnboarded: false,
        hasPassword: true,
      },
      isAuthenticated: true,
      isLoading: false,
    });

    render(
      <MainLayout>
        <div>Transactions Page</div>
      </MainLayout>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/onboarding');
    });
    expect(screen.queryByText('Transactions Page')).not.toBeInTheDocument();
  });

  test('renders /onboarding full-screen without Sidebar, Header, BottomNav, or FAB when isOnboarded is false', () => {
    (usePathname as jest.Mock).mockReturnValue('/onboarding');
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'u-1',
        fullName: 'Ana',
        email: 'ana@example.com',
        isOnboarded: false,
        hasPassword: true,
      },
      isAuthenticated: true,
      isLoading: false,
    });

    render(
      <MainLayout>
        <div>Onboarding Wizard Content</div>
      </MainLayout>,
    );

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('Onboarding Wizard Content')).toBeInTheDocument();
    expect(screen.queryByTestId('mock-sidebar')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-header')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-bottom-nav')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mock-fab')).not.toBeInTheDocument();
  });

  test('redirects authenticated user with isOnboarded: true from /onboarding to /transactions when no postOnboardingTarget is set', async () => {
    (usePathname as jest.Mock).mockReturnValue('/onboarding');
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'u-1',
        fullName: 'Ana',
        email: 'ana@example.com',
        isOnboarded: true,
        hasPassword: true,
      },
      isAuthenticated: true,
      isLoading: false,
      postOnboardingTarget: null,
      clearPostOnboardingTarget: jest.fn(),
    });

    render(
      <MainLayout>
        <div>Onboarding Wizard Content</div>
      </MainLayout>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/transactions');
    });
    expect(screen.queryByText('Onboarding Wizard Content')).not.toBeInTheDocument();
  });

  test('redirects to /transactions/new without overriding with /transactions when postOnboardingTarget is /transactions/new', async () => {
    (usePathname as jest.Mock).mockReturnValue('/onboarding');
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'u-1',
        fullName: 'Ana',
        email: 'ana@example.com',
        isOnboarded: true,
        hasPassword: true,
      },
      isAuthenticated: true,
      isLoading: false,
      postOnboardingTarget: '/transactions/new',
      clearPostOnboardingTarget: jest.fn(),
    });

    render(
      <MainLayout>
        <div>Step 4 Celebration</div>
      </MainLayout>,
    );

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/transactions/new');
    });
    expect(mockReplace).not.toHaveBeenCalledWith('/transactions');
  });

  test('renders full app shell for onboarded user on protected route', () => {
    (usePathname as jest.Mock).mockReturnValue('/transactions');
    (useAuth as jest.Mock).mockReturnValue({
      user: {
        id: 'u-1',
        fullName: 'Ana',
        email: 'ana@example.com',
        isOnboarded: true,
        hasPassword: true,
      },
      isAuthenticated: true,
      isLoading: false,
    });

    render(
      <MainLayout>
        <div>Transactions Content</div>
      </MainLayout>,
    );

    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('Transactions Content')).toBeInTheDocument();
    expect(screen.getByTestId('mock-sidebar')).toBeInTheDocument();
    expect(screen.getByTestId('mock-header')).toBeInTheDocument();
    expect(screen.getByTestId('mock-bottom-nav')).toBeInTheDocument();
    expect(screen.getByTestId('mock-fab')).toBeInTheDocument();
  });
});
