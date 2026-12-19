'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Search, Sun, Moon } from 'lucide-react';
import { useSearch } from '../lib/search-context';
import { useTheme } from '../lib/theme-context';
import { getActiveRouteMeta, isNavItemActive } from '../config/navigation';
import { APP_ROUTES } from '../lib/routes';
import HeaderProfileMenu from './layout/HeaderProfileMenu';
import BrandLogo from './brand/BrandLogo';
import { cn } from '../lib/utils';

export default function Header() {
  const { searchQuery, setSearchQuery } = useSearch();
  const { theme, toggleTheme } = useTheme();
  const pathname = usePathname();
  const meta = getActiveRouteMeta(pathname);

  useEffect(() => {
    setSearchQuery('');
  }, [pathname, setSearchQuery]);

  const renderTabsControl = (className?: string) => {
    if (meta.kind !== 'tabs') return null;

    return (
      <nav
        aria-label={`Vistas de ${meta.title}`}
        className={cn(
          'inline-flex items-center p-1 rounded-lg bg-muted/70 border border-border',
          className,
        )}
      >
        {meta.tabs.map((tab) => {
          const active = isNavItemActive(tab, pathname);
          return (
            <Link
              key={tab.id}
              href={tab.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    );
  };

  return (
    <div className="sticky top-0 z-30 shrink-0 bg-card border-b border-border">
      <header className="h-16 flex items-center justify-between gap-3 px-4 sm:px-6">
        {/* Mobile Logo (visible only below lg where Sidebar is hidden) */}
        <div className="flex lg:hidden items-center shrink-0">
          <Link
            href={APP_ROUTES.DASHBOARD}
            aria-label="Ir al inicio"
            className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <BrandLogo variant="horizontal" className="h-6 w-auto max-w-36" />
          </Link>
        </div>

        {/* Contextual primary slot */}
        <div className="flex-1 min-w-0 flex items-center gap-4">
          {meta.kind === 'search' && (
            <div className="w-full max-w-md relative flex items-center">
              <Search className="absolute left-3 w-4 h-4 text-muted-foreground pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={meta.searchPlaceholder}
                aria-label={meta.searchPlaceholder}
                className="w-full pl-9 pr-4 py-2 text-xs bg-muted/40 border border-border rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus:bg-card transition text-foreground placeholder:text-muted-foreground"
              />
            </div>
          )}

          {meta.kind === 'tabs' && (
            <div className="flex items-center gap-4 min-w-0">
              <h1 className="hidden lg:block text-base font-bold tracking-tight text-foreground truncate">
                {meta.title}
              </h1>
              {renderTabsControl('hidden lg:inline-flex')}
            </div>
          )}

          {meta.kind === 'title' && (
            <div className="hidden sm:flex items-center gap-2.5 min-w-0">
              <h1 className="text-base font-bold tracking-tight text-foreground truncate">
                {meta.title}
              </h1>
              {meta.badge && (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-2xs font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/70 shrink-0">
                  {meta.badge}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Right controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'light' ? 'Activar modo oscuro' : 'Activar modo claro'}
            className="lg:hidden p-2 min-h-10 min-w-10 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>

          <HeaderProfileMenu />
        </div>
      </header>

      {/* Compact mobile/tablet sub-bar for contextual tabs */}
      {meta.kind === 'tabs' && (
        <div className="lg:hidden border-t border-border px-4 py-2 flex items-center justify-between gap-3 bg-card">
          <span className="text-sm font-bold tracking-tight text-foreground truncate">
            {meta.title}
          </span>
          {renderTabsControl('shrink-0')}
        </div>
      )}
    </div>
  );
}
