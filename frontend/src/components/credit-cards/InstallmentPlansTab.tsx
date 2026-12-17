'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  FastForward,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
  formatStatementPeriodLabel,
} from '@sistema-contable/shared';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import { formatCardDateShort, getInstallmentPlanStatusBadgeMeta } from './credit-card-ui';

export interface InstallmentPlansTabProps {
  card: CreditCardListItemDto;
  plans: CreditCardInstallmentPlanDto[];
  currency: CurrencyInfo;
  onOpenPreexistingModal: () => void;
  onDeletePlan: (planId: string) => Promise<void>;
  onOpenDecayModal?: (plan: CreditCardInstallmentPlanDto) => void;
  onOpenRefundModal?: (plan: CreditCardInstallmentPlanDto) => void;
  onUndoTermination?: (planId: string) => Promise<void>;
}

export function InstallmentPlansTab({
  card,
  plans,
  currency,
  onOpenPreexistingModal,
  onDeletePlan,
  onOpenDecayModal,
  onOpenRefundModal,
  onUndoTermination,
}: InstallmentPlansTabProps) {
  const [expandedPlanIds, setExpandedPlanIds] = useState<Record<string, boolean>>({});
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyPlanId, setBusyPlanId] = useState<string | null>(null);

  const toggleExpand = (planId: string) => {
    setExpandedPlanIds((prev) => ({ ...prev, [planId]: !prev[planId] }));
  };

  const handleDelete = async (planId: string) => {
    setBusyPlanId(planId);
    try {
      await onDeletePlan(planId);
      setConfirmDeleteId(null);
    } finally {
      setBusyPlanId(null);
    }
  };

  const handleUndo = async (planId: string) => {
    if (!onUndoTermination) return;
    setBusyPlanId(planId);
    try {
      await onUndoTermination(planId);
    } finally {
      setBusyPlanId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Compras en cuotas</h2>
          <p className="text-xs text-muted-foreground">
            Cada plan descuenta el capital total de tu Línea disponible hoy y agenda sus cuotas en
            cada extracto.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenPreexistingModal}
            className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 text-xs font-semibold transition cursor-pointer"
          >
            <CalendarPlus className="w-4 h-4" />
            <span>+ Cuotas preexistentes</span>
          </button>

          <Link
            href={`/transactions/new?mode=quick&type=EXPENSE&accountId=${card.liabilityAccountId}&installments=true&returnTo=/credit-cards/${card.id}`}
            className="inline-flex items-center gap-1.5 min-h-11 px-4 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:opacity-95 transition"
          >
            <Plus className="w-4 h-4" />
            <span>+ Compra en cuotas</span>
          </Link>
        </div>
      </div>

      {plans.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center space-y-3">
          <p className="text-sm font-medium text-foreground">
            No tienes compras en cuotas registradas en esta tarjeta.
          </p>
          <p className="text-xs text-muted-foreground">
            Registra una compra financiada desde Transacción Rápida o carga cuotas preexistentes.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {plans.map((plan) => {
            const isExpanded = Boolean(expandedPlanIds[plan.id]);
            const statusMeta = getInstallmentPlanStatusBadgeMeta(plan.status);
            const totalScheduled = plan.installments.filter((i) => i.status === 'SCHEDULED').length;
            const progressPct =
              totalScheduled > 0
                ? Math.min(100, Math.round((plan.billedInstallmentsCount / totalScheduled) * 100))
                : 100;

            return (
              <div
                key={plan.id}
                className="rounded-xl border border-border bg-card shadow-xs overflow-hidden"
              >
                <div className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-foreground">
                          {plan.description}
                        </h3>
                        <span
                          className={cn(
                            'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border',
                            statusMeta.badgeClass,
                          )}
                        >
                          {statusMeta.label}
                        </span>
                        {plan.isPreexisting && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground border border-border">
                            Preexistente
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Fecha compra {formatCardDateShort(plan.purchaseDate)} ·{' '}
                        {plan.categoryAccountName} · {plan.installmentsCount} cuotas (desde cuota #
                        {plan.startInstallmentNumber})
                        {plan.withInterest ? ' · Con interés (A1)' : ' · Sin interés (0%)'}
                      </p>
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <div className="text-xs text-muted-foreground">Capital registrado</div>
                      <div className="text-lg font-bold tracking-tight tabular-nums text-foreground">
                        {formatCurrency(plan.totalCapital, currency)}
                      </div>
                      {plan.futureCapital > 0 && (
                        <div className="text-xs text-muted-foreground tabular-nums">
                          Por vencer: {formatCurrency(plan.futureCapital, currency)}
                        </div>
                      )}
                    </div>
                  </div>

                  {plan.status === 'ACTIVE' && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                        <span>
                          Facturadas {plan.billedInstallmentsCount} de {totalScheduled} cuotas
                        </span>
                        <span>
                          {plan.nextInstallmentPeriod
                            ? `Próxima: cuota #${plan.nextInstallmentNumber} (${formatStatementPeriodLabel(plan.nextInstallmentPeriod)})`
                            : 'Todas las cuotas facturadas'}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-primary transition-all"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
                    <button
                      type="button"
                      onClick={() => toggleExpand(plan.id)}
                      className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold cursor-pointer"
                    >
                      <span>{isExpanded ? 'Ocultar cronograma' : 'Ver cronograma'}</span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      {plan.status === 'ACTIVE' && onOpenRefundModal && (
                        <button
                          type="button"
                          onClick={() => onOpenRefundModal(plan)}
                          className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Devolución / Anulación</span>
                        </button>
                      )}

                      {plan.status === 'ACTIVE' && onOpenDecayModal && plan.futureCapital > 0 && (
                        <button
                          type="button"
                          onClick={() => onOpenDecayModal(plan)}
                          className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg border border-border bg-card hover:bg-muted text-xs font-semibold text-foreground cursor-pointer"
                        >
                          <FastForward className="w-3.5 h-3.5" />
                          <span>Decaimiento de cuotas</span>
                        </button>
                      )}

                      {plan.canUndoTermination && onUndoTermination && (
                        <button
                          type="button"
                          disabled={busyPlanId === plan.id}
                          onClick={() => handleUndo(plan.id)}
                          className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Deshacer</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyPlanId === plan.id}
                        onClick={() => setConfirmDeleteId(plan.id)}
                        className="inline-flex items-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 text-xs font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Eliminar</span>
                      </button>
                    </div>
                  </div>

                  {confirmDeleteId === plan.id && (
                    <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <span className="text-xs font-medium text-destructive">
                        ¿Eliminar este plan y su asiento contable por error de carga?
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-11 px-3 py-1.5 rounded-lg bg-card border border-border text-xs font-semibold cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busyPlanId === plan.id}
                          onClick={() => handleDelete(plan.id)}
                          className="min-h-11 px-3 py-1.5 rounded-lg bg-destructive text-destructive-foreground text-xs font-semibold cursor-pointer"
                        >
                          Confirmar
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {isExpanded && (
                  <div className="border-t border-border bg-muted/20 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-muted-foreground font-semibold">
                          <th className="py-2.5 px-4">Cuota</th>
                          <th className="py-2.5 px-4">Extracto</th>
                          <th className="py-2.5 px-4 text-right">Capital</th>
                          <th className="py-2.5 px-4 text-right">Interés</th>
                          <th className="py-2.5 px-4">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {plan.installments.map((inst) => (
                          <tr key={inst.id}>
                            <td className="py-2.5 px-4 font-semibold tabular-nums">
                              #{inst.installmentNumber} / {plan.installmentsCount}
                            </td>
                            <td className="py-2.5 px-4 text-muted-foreground">
                              {formatStatementPeriodLabel(inst.targetStatementPeriod)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-semibold tabular-nums">
                              {formatCurrency(inst.principalAmount, currency)}
                            </td>
                            <td className="py-2.5 px-4 text-right tabular-nums text-muted-foreground">
                              {formatCurrency(inst.interestAmount, currency)}
                            </td>
                            <td className="py-2.5 px-4">
                              <span className="text-xs font-medium text-muted-foreground">
                                {inst.status === 'SCHEDULED'
                                  ? inst.interestTransactionId
                                    ? 'Asentado'
                                    : inst.absorbedByCatchup
                                      ? 'Absorbido al día'
                                      : 'Agendada'
                                  : inst.status === 'ACCELERATED'
                                    ? 'Acelerada'
                                    : 'Anulada'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
