'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { CalendarClock, CreditCard, Handshake, Landmark } from 'lucide-react';
import {
  DashboardBaseCurrency,
  DashboardObligationSource,
  DashboardUpcomingObligation,
} from '@sistema-contable/shared';
import { cn, formatCurrency } from '@/lib/utils';

export interface UpcomingObligationsCardProps {
  obligations: DashboardUpcomingObligation[];
  currency: DashboardBaseCurrency;
}

type FilterKey = 'ALL' | DashboardObligationSource;

const FILTER_OPTIONS: Array<{ id: FilterKey; label: string }> = [
  { id: 'ALL', label: 'Todos' },
  { id: 'CREDIT_CARD', label: 'Tarjetas' },
  { id: 'LOAN', label: 'Préstamos' },
  { id: 'COMMITMENT', label: 'Pagos' },
];

function getSourceMeta(item: DashboardUpcomingObligation) {
  if (item.source === 'CREDIT_CARD') {
    return { label: 'Tarjeta', icon: CreditCard };
  }
  if (item.source === 'LOAN') {
    return { label: 'Préstamo', icon: Landmark };
  }
  return {
    label: item.direction === 'RECEIVABLE' ? 'Cobro' : 'Pago',
    icon: Handshake,
  };
}

function getUrgencyMeta(item: DashboardUpcomingObligation): { label: string; className: string } {
  if (item.status === 'OVERDUE') {
    return {
      label: 'Vencido',
      className: 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
    };
  }
  if (item.status === 'DUE_TODAY') {
    return {
      label: 'Hoy',
      className: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300',
    };
  }
  return {
    label: item.daysUntilDue === 1 ? 'En 1 día' : `En ${item.daysUntilDue} días`,
    className: 'bg-muted text-muted-foreground',
  };
}

export function UpcomingObligationsCard({ obligations, currency }: UpcomingObligationsCardProps) {
  const [filter, setFilter] = useState<FilterKey>('ALL');

  const filtered =
    filter === 'ALL' ? obligations : obligations.filter((item) => item.source === filter);

  return (
    <section
      aria-label="Próximos vencimientos"
      className="rounded-xl bg-card text-card-foreground border border-border p-5 shadow-xs flex flex-col gap-3 min-w-0"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base font-bold tracking-tight text-foreground truncate">
            Próximos vencimientos
          </h2>
          <span className="inline-flex items-center justify-center min-w-6 px-2 py-0.5 rounded-full text-2xs font-bold tabular-nums bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 shrink-0">
            {obligations.length}
          </span>
        </div>
      </div>

      {/* Filter chips */}
      <div
        role="tablist"
        aria-label="Filtrar vencimientos por origen"
        className="flex flex-wrap items-center gap-1.5"
      >
        {FILTER_OPTIONS.map((opt) => {
          const active = filter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setFilter(opt.id)}
              className={cn(
                'px-2.5 py-1 rounded-full text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                active
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700 dark:bg-indigo-950/60 dark:border-indigo-800 dark:text-indigo-300'
                  : 'bg-card border-border text-muted-foreground hover:text-foreground hover:bg-muted/50',
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {filtered.length === 0 ? (
        <div className="flex-1 min-h-40 flex flex-col items-center justify-center text-center gap-2">
          <CalendarClock className="w-6 h-6 text-muted-foreground" />
          <p className="text-xs text-muted-foreground">
            {obligations.length === 0
              ? 'No tienes vencimientos pendientes en los próximos 30 días.'
              : 'No hay vencimientos en esta categoría.'}
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {filtered.map((item) => {
            const sourceMeta = getSourceMeta(item);
            const urgencyMeta = getUrgencyMeta(item);
            const Icon = sourceMeta.icon;
            const isReceivable = item.direction === 'RECEIVABLE';

            return (
              <li key={item.id}>
                <Link
                  href={item.href}
                  className="flex items-center justify-between gap-3 py-2.5 px-1.5 -mx-1.5 rounded-lg hover:bg-muted/60 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-muted/70 text-muted-foreground flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground truncate">{item.title}</p>
                      <div className="flex items-center gap-1.5 mt-0.5">
                        <span className="text-3xs font-semibold text-muted-foreground">
                          {sourceMeta.label}
                        </span>
                        {item.subtitle && (
                          <span className="text-3xs text-muted-foreground truncate">
                            · {item.subtitle}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span
                      className={cn(
                        'text-sm font-bold tracking-tight tabular-nums',
                        isReceivable ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground',
                      )}
                    >
                      {isReceivable ? '+' : ''}
                      {formatCurrency(item.amount, currency)}
                    </span>
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded-full text-3xs font-semibold',
                        urgencyMeta.className,
                      )}
                    >
                      {urgencyMeta.label}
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
