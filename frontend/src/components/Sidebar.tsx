'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Moon, Sun, Plus, ChevronLeft, ChevronRight } from 'lucide-react';
import { useTheme } from '../lib/theme-context';
import { APP_ROUTES } from '../lib/routes';
import { navSections, footerNavItems } from '../config/navigation';
import { SidebarNavItem } from './navigation/SidebarNavItem';
import BrandLogo from './brand/BrandLogo';
import { cn } from '../lib/utils';

export default function Sidebar() {
  const pathname = usePathname();
  const { theme, toggleTheme } = useTheme();
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  useEffect(() => {
    const saved = localStorage.getItem('sidebar_collapsed');
    if (saved !== null) {
      setIsCollapsed(saved === 'true');
    }
  }, []);

  const toggleCollapse = () => {
    setIsCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('sidebar_collapsed', String(next));
      return next;
    });
  };

  return (
    <aside
      aria-label="Barra lateral principal"
      className={cn(
        'hidden lg:flex flex-col bg-card border-r border-border h-screen justify-between transition-all duration-300 ease-in-out shrink-0',
        isCollapsed ? 'w-20 p-3' : 'w-64 p-4',
      )}
    >
      <div className="flex flex-col min-h-0 flex-1 space-y-4">
        {/* Brand logo & collapse control */}
        <div
          className={cn(
            'flex items-center shrink-0',
            isCollapsed ? 'justify-center flex-col gap-2 py-1' : 'justify-between px-1 py-1',
          )}
        >
          <Link
            href={APP_ROUTES.DASHBOARD}
            aria-label="Ir al inicio"
            className="flex items-center overflow-hidden rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {isCollapsed ? (
              <BrandLogo variant="icon" className="w-8 h-8" />
            ) : (
              <BrandLogo variant="horizontal" className="h-7 w-auto max-w-44" />
            )}
          </Link>
          <button
            type="button"
            onClick={toggleCollapse}
            aria-label={isCollapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'}
            title={isCollapsed ? 'Expandir barra lateral' : 'Contraer barra lateral'}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4" />
            ) : (
              <ChevronLeft className="w-4 h-4" />
            )}
          </button>
        </div>

        {/* Primary CTA */}
        <div className={cn('shrink-0', isCollapsed ? 'flex justify-center' : 'px-0.5')}>
          <Link
            href={APP_ROUTES.NEW_TRANSACTION}
            title="Nueva transacción"
            className={cn(
              'flex items-center justify-center bg-brand-gradient hover:opacity-95 text-white font-semibold rounded-lg shadow-brand-glow-sm hover:shadow-brand-glow transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              isCollapsed ? 'w-10 h-10' : 'w-full gap-2 py-2.5 px-4 text-sm',
            )}
          >
            <Plus className="w-4 h-4 shrink-0" />
            {!isCollapsed && <span>Nueva transacción</span>}
          </Link>
        </div>

        {/* Flat navigation sections */}
        <nav
          className="flex-1 overflow-y-auto space-y-4 pr-0.5"
          aria-label="Navegación del sistema"
        >
          {navSections.map((section, index) => (
            <div key={section.id} className="space-y-1">
              {isCollapsed ? (
                index > 0 && <div className="border-t border-border my-2" aria-hidden="true" />
              ) : (
                <p className="px-3 pt-1 pb-0.5 text-3xs font-semibold uppercase tracking-wider text-muted-foreground">
                  {section.title}
                </p>
              )}
              {section.items.map((item) => (
                <SidebarNavItem
                  key={item.id}
                  item={item}
                  pathname={pathname}
                  isCollapsed={isCollapsed}
                />
              ))}
            </div>
          ))}
        </nav>
      </div>

      {/* Fixed footer: Settings & Theme toggle */}
      <div className="pt-3 mt-3 border-t border-border space-y-1 shrink-0">
        {footerNavItems.map((item) => (
          <SidebarNavItem key={item.id} item={item} pathname={pathname} isCollapsed={isCollapsed} />
        ))}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'light' ? 'Activar modo oscuro' : 'Activar modo claro'}
          title={(() => {
            if (!isCollapsed) return undefined;
            return theme === 'light' ? 'Modo oscuro' : 'Modo claro';
          })()}
          className={cn(
            'flex items-center w-full rounded-lg text-sm font-medium text-muted-foreground hover:bg-muted/70 hover:text-foreground transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            isCollapsed ? 'justify-center p-2.5' : 'gap-3 px-3 py-2',
          )}
        >
          {theme === 'light' ? (
            <Moon className="w-4 h-4 shrink-0" />
          ) : (
            <Sun className="w-4 h-4 shrink-0" />
          )}
          {!isCollapsed && <span>{theme === 'light' ? 'Modo oscuro' : 'Modo claro'}</span>}
        </button>
      </div>
    </aside>
  );
}
