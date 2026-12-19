import React from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, ReceiptText } from 'lucide-react';
import { DashboardBaseCurrency, DashboardRecentTransaction } from '@sistema-contable/shared';
import { cn, formatCurrency } from '@/lib/utils';

export interface RecentTransactionsCardProps {
  transactions: DashboardRecentTransaction[];
  currency: DashboardBaseCurrency;
}

function getKindMeta(kind: DashboardRecentTransaction['kind']) {
  if (kind === 'INCOME') {
    return {
      icon: ArrowDownLeft,
      badgeClass: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400',
      amountClass: 'text-emerald-600 dark:text-emerald-400',
      prefix: '+',
    };
  }
  if (kind === 'EXPENSE') {
    return {
      icon: ArrowUpRight,
      badgeClass: 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400',
      amountClass: 'text-foreground',
      prefix: '-',
    };
  }
  return {
    icon: ArrowLeftRight,
    badgeClass: 'bg-muted text-muted-foreground',
    amountClass: 'text-foreground',
    prefix: '',
  };
}

function formatShortDate(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}`;
}

export function RecentTransactionsCard({ transactions, currency }: RecentTransactionsCardProps) {
  return (
    <section
      aria-label="Últimos movimientos"
      className="rounded-xl bg-card text-card-foreground border border-border p-5 shadow-xs flex flex-col gap-3 min-w-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold tracking-tight text-foreground">Últimos movimientos</h2>
        <Link
          href="/transactions"
          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline rounded-md shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>Ver todo</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {transactions.length === 0 ? (
        <div className="flex-1 min-h-40 flex flex-col items-center justify-center text-center gap-3">
          <div className="w-11 h-11 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <ReceiptText className="w-5 h-5" />
          </div>
          <p className="text-xs text-muted-foreground max-w-xs">
            Aún no registraste movimientos. Agrega el primero para ver tu actividad aquí.
          </p>
          <Link
            href="/transactions/new"
            className="inline-flex items-center justify-center min-h-10 px-4 py-2 rounded-lg bg-brand-gradient text-white text-xs font-semibold shadow-brand-glow-sm hover:opacity-95 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Registrar movimiento
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {transactions.map((tx) => {
            const meta = getKindMeta(tx.kind);
            const Icon = meta.icon;
            return (
              <li key={tx.id}>
                <Link
                  href="/transactions"
                  className="flex items-center justify-between gap-3 py-2.5 px-1.5 -mx-1.5 rounded-lg hover:bg-muted/60 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={cn(
                        'w-9 h-9 rounded-lg flex items-center justify-center shrink-0',
                        meta.badgeClass,
                      )}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">
                        {tx.description}
                      </p>
                      <p className="text-3xs text-muted-foreground truncate mt-0.5">
                        {tx.primaryAccountName}
                        {tx.counterpartyAccountName ? ` · ${tx.counterpartyAccountName}` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-0.5 shrink-0">
                    <span
                      className={cn(
                        'text-sm font-bold tracking-tight tabular-nums',
                        meta.amountClass,
                      )}
                    >
                      {meta.prefix}
                      {formatCurrency(tx.amountBase, currency)}
                    </span>
                    <span className="text-3xs text-muted-foreground tabular-nums">
                      {formatShortDate(tx.accountingDate)}
                    </span>
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
