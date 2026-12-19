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
    <main className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground px-4 py-10 sm:py-12">
      <div className="mb-6 sm:mb-8 flex justify-center">
        <BrandLogo variant="square" className="h-24 sm:h-28 w-auto" priority />
      </div>

      <section
        className={cn(
          'w-full max-w-md bg-card text-card-foreground border border-border rounded-xl shadow-sm p-6 sm:p-8 space-y-6',
          className,
        )}
      >
        <header className="space-y-1 text-left">
          <h1 className="text-xl font-bold tracking-tight text-foreground">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </header>

        {children}
      </section>

      {footer && <div className="mt-6 text-center text-sm text-muted-foreground">{footer}</div>}
    </main>
  );
}
