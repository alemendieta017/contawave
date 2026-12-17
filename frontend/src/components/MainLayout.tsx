'use client';

import React, { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import Sidebar from './Sidebar';
import Header from './Header';
import BottomNav from './BottomNav';
import FloatingActionButton from './FloatingActionButton';

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();

  const publicAuthRoutes = ['/', '/login', '/signup', '/forgot-password', '/reset-password'];
  const isAuthPage = publicAuthRoutes.includes(pathname);
  const isOnboardingPage = pathname === '/onboarding';

  const shouldRedirectToLogin = !isLoading && !isAuthenticated && !isAuthPage;
  const shouldRedirectToOnboarding =
    !isLoading && isAuthenticated && !!user && !user.isOnboarded && !isOnboardingPage;
  const shouldRedirectToTransactions =
    !isLoading && isAuthenticated && !!user && user.isOnboarded && (isAuthPage || isOnboardingPage);

  useEffect(() => {
    if (isLoading) return;

    if (shouldRedirectToLogin) {
      router.replace('/login');
    } else if (shouldRedirectToOnboarding) {
      router.replace('/onboarding');
    } else if (shouldRedirectToTransactions) {
      router.replace('/transactions');
    }
  }, [
    isLoading,
    shouldRedirectToLogin,
    shouldRedirectToOnboarding,
    shouldRedirectToTransactions,
    router,
  ]);

  if (
    isLoading ||
    shouldRedirectToLogin ||
    shouldRedirectToOnboarding ||
    shouldRedirectToTransactions
  ) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="flex flex-col items-center space-y-4">
          <div className="w-10 h-10 border-4 border-ring border-t-transparent rounded-full animate-spin"></div>
          <span className="text-xs text-muted-foreground font-semibold">
            Cargando aplicación...
          </span>
        </div>
      </div>
    );
  }

  const isTransactionEntryPage =
    pathname === '/transactions/new' || pathname?.startsWith('/transactions/new/');
  const isMatrixPage =
    pathname === '/budgets/matrix' ||
    pathname === '/reports/cash-flow' ||
    pathname === '/reports/income-statement/forecast' ||
    pathname === '/reports/forecast';

  if (isAuthPage || isOnboardingPage) {
    return <>{children}</>;
  }

  return (
    <div className="flex h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 overflow-hidden">
      {/* Permanent sidebar on desktop */}
      <Sidebar />

      {/* Main app container */}
      <div className="flex flex-col flex-1 overflow-hidden">
        {/* Top Header - hidden on the dedicated transaction entry route */}
        {!isTransactionEntryPage && <Header />}

        {/* Dynamic page content scrollarea */}
        <main
          className={`flex-1 overflow-y-auto ${
            isTransactionEntryPage || isMatrixPage
              ? 'p-0 overflow-hidden'
              : 'px-4 py-6 sm:px-6 lg:px-8 pb-24 lg:pb-8'
          }`}
        >
          <div
            className={
              isTransactionEntryPage || isMatrixPage
                ? 'h-full w-full flex flex-col'
                : 'max-w-[1800px] w-full mx-auto'
            }
          >
            {children}
          </div>
        </main>
      </div>

      {/* Floating Action Button */}
      {!isTransactionEntryPage && !isMatrixPage && <FloatingActionButton />}

      {/* Mobile Bottom Navigation Bar */}
      {!isTransactionEntryPage && <BottomNav />}
    </div>
  );
}
