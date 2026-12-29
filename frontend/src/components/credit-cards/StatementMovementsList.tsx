'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  addMonthsToPeriod,
  CreditCardDetailResponse,
  CreditCardMovementDto,
} from '@sistema-contable/shared';
import {
  AlertCircle,
  CalendarArrowUp,
  ExternalLink,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Undo2,
} from 'lucide-react';
import { api } from '../../services/api';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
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
  selectedPeriod?: string;
  onUpdated?: (detail: CreditCardDetailResponse) => void;
  onReload?: () => Promise<void> | void;
  onOpenRefundModal: () => void;
}

export function StatementMovementsList({
  movements,
  currency,
  liabilityAccountId,
  cardId,
  selectedPeriod,
  onUpdated,
  onReload,
  onOpenRefundModal,
}: StatementMovementsListProps) {
  const [filter, setFilter] = useState<MovementFilterTab>('ALL');
  const [search, setSearch] = useState('');
  const [busyTxId, setBusyTxId] = useState<string | null>(null);
  const [confirmDeleteTxId, setConfirmDeleteTxId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');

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

  const handleCycleOverride = async (txId: string, targetStatementPeriod: string | null) => {
    setActionError('');
    setBusyTxId(txId);
    try {
      const updated = await api.creditCards.setTransactionCycleOverride(
        cardId,
        txId,
        { targetStatementPeriod },
        selectedPeriod,
      );
      if (onUpdated) {
        onUpdated(updated);
      } else if (onReload) {
        await onReload();
      }
    } catch (err: unknown) {
      setActionError(getErrorMessage(err, 'No se pudo mover el movimiento de resumen.'));
    } finally {
      setBusyTxId(null);
    }
  };

  const handleDeleteMovement = async (txId: string) => {
    setActionError('');
    setBusyTxId(txId);
    try {
      await api.transactions.delete(txId);
      setConfirmDeleteTxId(null);
      if (onReload) {
        await onReload();
      }
    } catch (err: unknown) {
      setActionError(getErrorMessage(err, 'No se pudo eliminar el movimiento.'));
    } finally {
      setBusyTxId(null);
    }
  };

  const renderMovementActions = (mv: CreditCardMovementDto, mobile = false) => {
    if (mv.originModule !== 'MANUAL' || !mv.transactionId) return null;
    const txId = mv.transactionId;
    const isBusy = busyTxId === txId;
    const isConfirmingDelete = confirmDeleteTxId === txId;

    if (isConfirmingDelete) {
      return (
        <div className={cn('flex flex-wrap items-center gap-1.5', mobile ? 'pt-1' : 'justify-end')}>
          <span className="text-xs font-medium text-rose-700 dark:text-rose-300">¿Eliminar?</span>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setConfirmDeleteTxId(null)}
            className="min-h-8 px-2 py-1 rounded-md border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted cursor-pointer disabled:opacity-50"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleDeleteMovement(txId)}
            className="min-h-8 px-2.5 py-1 rounded-md bg-destructive text-destructive-foreground text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            Confirmar
          </button>
        </div>
      );
    }

    return (
      <div className={cn('flex flex-wrap items-center gap-2', mobile ? '' : 'justify-end')}>
        {mv.canDeferToNext && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleCycleOverride(txId, addMonthsToPeriod(mv.naturalPeriod, 1))}
            className="inline-flex items-center gap-1 min-h-8 px-2 py-1 rounded-md border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer disabled:opacity-50"
          >
            <CalendarArrowUp className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Pasar al próximo</span>
          </button>
        )}
        {mv.canRevertDefer && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleCycleOverride(txId, null)}
            className="inline-flex items-center gap-1 min-h-8 px-2 py-1 rounded-md border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition cursor-pointer disabled:opacity-50"
          >
            <Undo2 className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Volver a este resumen</span>
          </button>
        )}
        <Link
          href={`/transactions/new?edit=${txId}&returnTo=/credit-cards/${cardId}`}
          title="Editar movimiento"
          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          <span>{mobile ? 'Editar →' : 'Editar'}</span>
          {!mobile && <ExternalLink className="w-3.5 h-3.5" />}
        </Link>
        <button
          type="button"
          disabled={isBusy}
          aria-label={`Eliminar ${mv.description}`}
          title="Eliminar movimiento"
          onClick={() => setConfirmDeleteTxId(txId)}
          className="inline-flex items-center gap-1 min-h-8 px-1.5 py-1 rounded-md text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition cursor-pointer disabled:opacity-50"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span className={mobile ? '' : 'sr-only'}>Eliminar</span>
        </button>
      </div>
    );
  };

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

        {actionError && (
          <div
            role="alert"
            className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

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
                  <th className="py-3 px-4 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70 text-sm">
                {filteredMovements.map((mv) => {
                  const badge = getMovementKindBadgeMeta(mv.kind);
                  const isEstimatedInterest =
                    mv.kind === 'INSTALLMENT_INTEREST' && !mv.interestPosted;
                  return (
                    <tr key={mv.id} className="hover:bg-muted/20 transition-colors">
                      <td className="py-3 px-4 text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                        {formatCardDateShort(mv.date)}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-foreground">{mv.description}</span>
                          {isEstimatedInterest && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-muted/70 text-muted-foreground border border-border/70">
                              Estimado
                            </span>
                          )}
                        </div>
                        {mv.isOverridden && (
                          <span className="inline-block mt-0.5 text-xs text-indigo-600 dark:text-indigo-400 font-medium">
                            Pasado al resumen {mv.effectivePeriod}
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
                        {mv.counterpartAccountName || '—'}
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
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {renderMovementActions(mv)}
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
              const isEstimatedInterest = mv.kind === 'INSTALLMENT_INTEREST' && !mv.interestPosted;
              return (
                <div key={mv.id} className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium text-foreground">
                          {mv.description}
                        </span>
                        {isEstimatedInterest && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-muted/70 text-muted-foreground border border-border/70">
                            Estimado
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {formatCardDateShort(mv.date)} · {mv.counterpartAccountName || '—'}
                      </div>
                      {mv.isOverridden && (
                        <span className="inline-block mt-0.5 text-xs text-indigo-600 dark:text-indigo-400 font-medium">
                          Pasado al resumen {mv.effectivePeriod}
                        </span>
                      )}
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border',
                        badge.badgeClass,
                      )}
                    >
                      {badge.label}
                    </span>
                    {renderMovementActions(mv, true)}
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
