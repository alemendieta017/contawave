'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, ReceiptText, Wallet, Menu, Plus } from 'lucide-react';
import { useTheme } from '../lib/theme-context';
import { api } from '../services/api';
import { APP_ROUTES } from '../lib/routes';
import { MobileNavDrawer } from './navigation/MobileNavDrawer';
import { mobileDrawerSections, isNavItemActive } from '../config/navigation';
import { cn } from '../lib/utils';

export default function BottomNav() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const handleLogout = () => {
    api.auth.logout();
    window.location.href = '/';
  };

  const isHomeActive = pathname === APP_ROUTES.DASHBOARD;
  const isTransactionsActive = pathname.startsWith(APP_ROUTES.TRANSACTIONS);
  const isAccountsActive = pathname.startsWith(APP_ROUTES.ACCOUNTS);
  const isMoreActive =
    isMenuOpen ||
    pathname.startsWith('/settings') ||
    pathname.startsWith('/periods') ||
    mobileDrawerSections.some((section) =>
      section.items.some((item) => isNavItemActive(item, pathname)),
    );

  const itemClasses = (active: boolean) =>
    cn(
      'flex flex-col items-center justify-center flex-1 py-1 min-h-12 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      active
        ? 'text-indigo-600 dark:text-indigo-400 font-semibold'
        : 'text-muted-foreground hover:text-foreground',
    );

  return (
    <>
      <nav
        aria-label="Navegación inferior móvil"
        className="lg:hidden fixed bottom-0 left-0 right-0 h-16 bg-card/95 backdrop-blur-md border-t border-border flex items-center justify-around px-1.5 z-40 shadow-lg"
      >
        <Link
          href={APP_ROUTES.DASHBOARD}
          aria-label="Inicio"
          aria-current={isHomeActive ? 'page' : undefined}
          className={itemClasses(isHomeActive)}
        >
          <LayoutDashboard className="w-5 h-5" />
          <span className="text-3xs mt-1">Inicio</span>
        </Link>

        <Link
          href={APP_ROUTES.TRANSACTIONS}
          aria-label="Registro de transacciones"
          aria-current={isTransactionsActive ? 'page' : undefined}
          className={itemClasses(isTransactionsActive)}
        >
          <ReceiptText className="w-5 h-5" />
          <span className="text-3xs mt-1">Registro</span>
        </Link>

        <div className="flex items-center justify-center px-1">
          <Link
            href={APP_ROUTES.NEW_TRANSACTION}
            aria-label="Nueva transacción"
            title="Nueva transacción"
            className="w-12 h-12 -mt-5 rounded-full bg-brand-gradient text-white flex items-center justify-center shadow-brand-glow hover:scale-105 active:scale-95 transition-transform border-2 border-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-6 h-6" />
          </Link>
        </div>

        <Link
          href={APP_ROUTES.ACCOUNTS}
          aria-label="Cuentas"
          aria-current={isAccountsActive ? 'page' : undefined}
          className={itemClasses(isAccountsActive)}
        >
          <Wallet className="w-5 h-5" />
          <span className="text-3xs mt-1">Cuentas</span>
        </Link>

        <button
          type="button"
          aria-label="Abrir más opciones de menú"
          aria-expanded={isMenuOpen}
          onClick={() => setIsMenuOpen(true)}
          className={cn(itemClasses(isMoreActive), 'cursor-pointer')}
        >
          <Menu className="w-5 h-5" />
          <span className="text-3xs mt-1">Más</span>
        </button>
      </nav>

      <MobileNavDrawer
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        pathname={pathname}
        theme={theme}
        onThemeToggle={toggleTheme}
        onLogout={handleLogout}
      />
    </>
  );
}
