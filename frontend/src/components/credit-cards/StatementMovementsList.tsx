'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ExternalLink, Plus, RotateCcw, Search } from 'lucide-react';
import { CreditCardMovementDto } from '@sistema-contable/shared';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import {
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  CC_CHIP_ACTIVE,
  CC_CHIP_INACTIVE,
  formatCardDateShort,
  getMovementKindBadgeMeta,
  matchesMovementFilter,
  MovementFilterTab,
} from './credit-card-ui';

const FILTER_TABS: Array<{ id: MovementFilterTab; label: string }> = [
  { id: 'ALL', label: 'Todos' },
  { id: 'PURCHASES', label: 'Compras' },
  { id: 'INSTALLMENTS', label: 'Cuotas' },
  { id: 'PAYMENTS', label: 'Pagos' },
  { id: 'REFUNDS', label: 'Reintegros' },
  { id: 'CHARGES', label: 'Cargos' },
];

export interface StatementMovementsListProps {
  movements: CreditCardMovementDto[];
  currency: CurrencyInfo;
  liabilityAccountId: string;
  cardId: string;
  onOpenRefundModal: () => void;
}

export function StatementMovementsList({
  movements,
  currency,
  liabilityAccountId,
  cardId,
  onOpenRefundModal,
}: StatementMovementsListProps) {
  const [filter, setFilter] = useState<MovementFilterTab>('ALL');
  const [search, setSearch] = useState('');

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    return movements.filter((mv) => {
      if (!matchesMovementFilter(mv.kind, filter)) return false;
      if (!q) return true;
      return (
        mv.description.toLowerCase().includes(q) ||
        (mv.counterpartAccountName || '').toLowerCase().includes(q)
      );
    });
  }, [movements, filter, search]);

  return (
    <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
      <div className="p-4 sm:p-5 border-b border-border/70 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-foreground">Movimientos del extracto</h3>
            <p className="text-xs text-muted-foreground">
              Detalle de compras, cuotas, pagos y reintegros de este período.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onOpenRefundModal} className={CC_BTN_SECONDARY}>
              <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />
              <span>Registrar reintegro</span>
            </button>

            <Link
              href={`/transactions/new?mode=quick&type=EXPENSE&accountId=${liabilityAccountId}&returnTo=/credit-cards/${cardId}`}
              className={CC_BTN_TONAL}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Nueva compra</span>
            </Link>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {FILTER_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={cn(
                  'min-h-11 sm:min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  filter === tab.id ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar movimiento..."
              className="w-full min-h-11 sm:min-h-9 rounded-lg border border-border bg-slate-50/70 dark:bg-slate-950/50 pl-9 pr-3 py-2 sm:py-1.5 text-xs text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        </div>
      </div>

      {filteredMovements.length === 0 ? (
        <div className="p-8 text-center text-xs text-muted-foreground">
          No hay movimientos registrados para este filtro en el extracto seleccionado.
        </div>
      ) : (
        <>
          {/* Desktop table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-border/70 bg-muted/30 text-xs font-semibold text-muted-foreground">
                  <th className="py-3 px-4">Fecha</th>
                  <th className="py-3 px-4">Concepto</th>
                  <th className="py-3 px-4">Tipo</th>
                  <th className="py-3 px-4">Cuenta / Categoría</th>
                  <th className="py-3 px-4 text-right">Monto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70 text-sm">
                {filteredMovements.map((mv) => {
                  const badge = getMovementKindBadgeMeta(mv.kind);
                  return (
                    <tr key={mv.id} className="hover:bg-muted/20 transition-colors">
                      <td className="py-3 px-4 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {formatCardDateShort(mv.date)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-foreground">{mv.description}</div>
                        {mv.isOverridden && (
                          <span className="inline-block mt-0.5 text-xs text-indigo-600 dark:text-indigo-400 font-medium">
                            Pasado al extracto {mv.effectivePeriod}
                          </span>
                        )}
                        {mv.kind === 'INSTALLMENT_INTEREST' &&
                          !mv.interestPosted &&
                          !mv.absorbedByCatchup && (
                            <span className="inline-block mt-0.5 text-xs text-muted-foreground">
                              Pendiente de confirmar al cerrar
                            </span>
                          )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={cn(
                            'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap',
                            badge.badgeClass,
                          )}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5">
                          <span>{mv.counterpartAccountName || '—'}</span>
                          {mv.originModule === 'MANUAL' && mv.transactionId && (
                            <Link
                              href={`/transactions/new?edit=${mv.transactionId}&returnTo=/credit-cards/${cardId}`}
                              title="Editar movimiento"
                              className="text-indigo-600 dark:text-indigo-400 hover:underline inline-flex items-center"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </Link>
                          )}
                        </div>
                      </td>
                      <td
                        className={cn(
                          'py-3 px-4 text-right font-bold tracking-tight tabular-nums whitespace-nowrap',
                          mv.amount < 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-foreground',
                        )}
                      >
                        {mv.amount > 0 ? '+' : ''}
                        {formatCurrency(mv.amount, currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile stacked cards */}
          <div className="md:hidden divide-y divide-border/70">
            {filteredMovements.map((mv) => {
              const badge = getMovementKindBadgeMeta(mv.kind);
              return (
                <div key={mv.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-foreground">{mv.description}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {formatCardDateShort(mv.date)} · {mv.counterpartAccountName || '—'}
                      </div>
                    </div>
                    <div
                      className={cn(
                        'text-sm font-bold tracking-tight tabular-nums text-right shrink-0',
                        mv.amount < 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-foreground',
                      )}
                    >
                      {mv.amount > 0 ? '+' : ''}
                      {formatCurrency(mv.amount, currency)}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border',
                        badge.badgeClass,
                      )}
                    >
                      {badge.label}
                    </span>
                    {mv.originModule === 'MANUAL' && mv.transactionId && (
                      <Link
                        href={`/transactions/new?edit=${mv.transactionId}&returnTo=/credit-cards/${cardId}`}
                        className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                      >
                        Editar →
                      </Link>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
