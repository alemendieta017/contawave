import React from 'react';
import Link from 'next/link';
import { ArrowRight, Wallet } from 'lucide-react';
import { DashboardBaseCurrency, DashboardCashAccountItem } from '@sistema-contable/shared';
import { formatCurrency } from '@/lib/utils';

export interface AvailableCashCardProps {
  total: number;
  accounts: DashboardCashAccountItem[];
  currency: DashboardBaseCurrency;
}

export function AvailableCashCard({ total, accounts, currency }: AvailableCashCardProps) {
  const hasMoreThanThree = accounts.length >= 4;
  const visibleAccounts = hasMoreThanThree ? accounts.slice(0, 2) : accounts;
  const remainingAccounts = hasMoreThanThree ? accounts.slice(2) : [];
  const remainingSum = remainingAccounts.reduce((sum, acc) => sum + acc.balance, 0);

  return (
    <section
      aria-label="Efectivo disponible"
      className="rounded-xl bg-card text-card-foreground border border-border p-5 shadow-xs flex flex-col justify-between gap-3 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground">Efectivo disponible</span>
        <Link
          href="/accounts"
          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>Cuentas</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <p className="text-2xl sm:text-3xl font-bold tracking-tight tabular-nums text-foreground truncate">
        {formatCurrency(total, currency)}
      </p>

      {accounts.length === 0 ? (
        <div className="pt-2 border-t border-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Wallet className="w-4 h-4 shrink-0" />
            <span>Sin cuentas líquidas</span>
          </div>
          <Link
            href="/accounts"
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
          >
            Agregar
          </Link>
        </div>
      ) : (
        <ul className="pt-2 border-t border-border space-y-1.5">
          {visibleAccounts.map((acc) => (
            <li key={acc.id} className="flex items-center justify-between gap-3 text-xs">
              <span className="text-muted-foreground truncate">{acc.name}</span>
              <span className="font-bold tracking-tight tabular-nums text-foreground shrink-0">
                {formatCurrency(acc.balance, currency)}
              </span>
            </li>
          ))}
          {hasMoreThanThree && (
            <li>
              <Link
                href="/accounts"
                className="flex items-center justify-between gap-3 text-xs rounded-md py-0.5 text-indigo-600 dark:text-indigo-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate font-medium">
                  Otras {remainingAccounts.length} cuentas
                </span>
                <span className="font-bold tracking-tight tabular-nums shrink-0">
                  {formatCurrency(remainingSum, currency)}
                </span>
              </Link>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
