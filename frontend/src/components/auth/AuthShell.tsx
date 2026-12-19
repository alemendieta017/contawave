import React from 'react';
import BrandLogo from '@/components/brand/BrandLogo';
import { cn } from '@/lib/utils';

export const AUTH_LABEL_CLASS = 'block text-sm font-medium text-foreground mb-1.5';

export const AUTH_INPUT_CLASS =
  'block w-full h-11 px-3 bg-background border border-input rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition';

export const AUTH_PRIMARY_BUTTON_CLASS =
  'w-full h-11 flex items-center justify-center px-4 rounded-lg shadow-brand-glow-sm hover:shadow-brand-glow text-sm font-semibold text-white bg-brand-gradient hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed transition cursor-pointer';

export const AUTH_LINK_CLASS =
  'font-semibold text-indigo-600 dark:text-brand-wave hover:underline rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const AUTH_ERROR_ALERT_CLASS =
  'bg-destructive/10 border border-destructive/30 text-destructive px-4 py-3 rounded-lg text-sm';

export const AUTH_SUCCESS_ALERT_CLASS =
  'bg-brand-teal/10 border border-brand-teal/30 text-foreground px-4 py-3 rounded-lg text-sm';

export interface AuthShellProps {
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export default function AuthShell({
  title,
  subtitle,
  footer,
  children,
  className,
}: AuthShellProps) {
  return (
    <main className="relative isolate min-h-screen flex flex-col items-center justify-center bg-background text-foreground px-4 py-10 sm:py-12">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
      >
        <div className="absolute -top-24 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-indigo-200/45 blur-3xl dark:bg-indigo-900/25 sm:h-96 sm:w-96" />
        <div className="absolute -bottom-24 right-1/4 h-72 w-72 rounded-full bg-indigo-100/50 blur-3xl dark:bg-indigo-950/40" />
      </div>

      <div className="mb-7 sm:mb-9 flex justify-center">
        <BrandLogo variant="square" className="h-28 sm:h-36 w-auto" priority />
      </div>

      <section
        className={cn(
          'w-full max-w-md overflow-hidden bg-card text-card-foreground border border-border rounded-xl shadow-lg shadow-indigo-950/5 dark:shadow-none',
          className,
        )}
      >
        <div aria-hidden="true" className="h-1 w-full bg-brand-gradient" />

        <div className="p-6 sm:p-8 space-y-6">
          <header className="space-y-1.5 text-center">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">
              {title}
            </h1>
            {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
          </header>

          {children}
        </div>
      </section>

      {footer && <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>}
    </main>
  );
}
