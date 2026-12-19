'use client';

import React, { useEffect, useRef } from 'react';
import Link from 'next/link';
import { X, Moon, Sun, LogOut, Settings } from 'lucide-react';
import { mobileDrawerSections, isNavItemActive } from '../../config/navigation';
import BrandLogo from '../brand/BrandLogo';
import { cn } from '../../lib/utils';

export interface MobileNavDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  pathname: string;
  onThemeToggle?: () => void;
  theme?: string;
  onLogout?: () => void;
}

export const MobileNavDrawer: React.FC<MobileNavDrawerProps> = ({
  isOpen,
  onClose,
  pathname,
  onThemeToggle,
  theme,
  onLogout,
}) => {
  const drawerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && isOpen) {
        onClose();
      }
    };

    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="lg:hidden fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex flex-col justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Menú de navegación"
    >
      <div className="flex-1" onClick={onClose} aria-hidden="true" />

      <div
        ref={drawerRef}
        className="bg-card text-card-foreground rounded-t-2xl p-5 space-y-5 shadow-2xl border-t border-border max-h-screen overflow-y-auto"
      >
        <div className="flex justify-between items-center pb-3 border-b border-border">
          <BrandLogo variant="horizontal" className="h-5 w-auto max-w-32" />
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar menú"
            className="w-10 h-10 flex items-center justify-center rounded-full bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          {mobileDrawerSections.map((section) => (
            <section key={section.id} aria-label={section.title}>
              <h4 className="text-3xs font-semibold uppercase tracking-wider text-muted-foreground mb-2 px-1">
                {section.title}
              </h4>
              <div className="grid grid-cols-2 gap-2.5">
                {section.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = isNavItemActive(item, pathname);
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={onClose}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'flex items-center gap-2.5 px-3 py-2.5 min-h-12 rounded-xl border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isActive
                          ? 'bg-indigo-50 border-indigo-200 text-indigo-700 font-semibold dark:bg-indigo-950/50 dark:border-indigo-800 dark:text-indigo-300'
                          : 'bg-muted/40 border-border text-foreground hover:bg-muted',
                      )}
                    >
                      <div
                        className={cn(
                          'p-1.5 rounded-lg shrink-0',
                          isActive
                            ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/60 dark:text-indigo-300'
                            : 'bg-card text-muted-foreground border border-border',
                        )}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <span className="text-xs font-medium truncate">{item.name}</span>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>

        {/* Compact footer */}
        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-border">
          <Link
            href="/settings"
            onClick={onClose}
            className="flex flex-col items-center justify-center gap-1 min-h-12 px-2 py-2 rounded-xl bg-muted/50 border border-border text-xs font-medium text-foreground hover:bg-muted transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Settings className="w-4 h-4 text-muted-foreground" />
            <span className="text-2xs">Ajustes</span>
          </Link>

          {onThemeToggle && (
            <button
              type="button"
              onClick={() => {
                onThemeToggle();
                onClose();
              }}
              className="flex flex-col items-center justify-center gap-1 min-h-12 px-2 py-2 rounded-xl bg-muted/50 border border-border text-xs font-medium text-foreground hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {theme === 'light' ? (
                <Moon className="w-4 h-4 text-muted-foreground" />
              ) : (
                <Sun className="w-4 h-4 text-muted-foreground" />
              )}
              <span className="text-2xs">Cambiar tema</span>
            </button>
          )}

          {onLogout && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onLogout();
              }}
              className="flex flex-col items-center justify-center gap-1 min-h-12 px-2 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/50 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/40 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogOut className="w-4 h-4" />
              <span className="text-2xs">Cerrar sesión</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default MobileNavDrawer;
