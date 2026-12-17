'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, RotateCcw, Save } from 'lucide-react';
import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardListItemDto,
  CreditCardPaymentPlanResponse,
  CreditCardPaymentPlanRowDto,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { api } from '../../services/api';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import { CC_BTN_PRIMARY, CC_BTN_SECONDARY } from './credit-card-ui';

export interface PaymentPlanningTabProps {
  card: CreditCardListItemDto;
  currency: CurrencyInfo;
}

interface DraftRowValues {
  plannedUsage: string;
  plannedPayment: string;
}

interface ComputedPlanRow {
  baseRow: CreditCardPaymentPlanRowDto;
  debtOfMonth: number;
  endingFinanced: number;
  effectivePayment: number;
  plannedUsage: number;
  statusLabel: CreditCardPaymentPlanRowDto['statusLabel'];
  usageEdited: boolean;
  paymentEdited: boolean;
}

export function PaymentPlanningTab({ card, currency }: PaymentPlanningTabProps) {
  const [plan, setPlan] = useState<CreditCardPaymentPlanResponse | null>(null);
  const [drafts, setDrafts] = useState<Record<string, DraftRowValues>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saveMessage, setSaveMessage] = useState('');

  const syncDraftsFromResponse = useCallback((res: CreditCardPaymentPlanResponse) => {
    const next: Record<string, DraftRowValues> = {};
    for (const row of res.rows) {
      next[row.duePeriod] = {
        plannedUsage: row.plannedUsage > 0 ? String(row.plannedUsage) : '',
        plannedPayment:
          row.plannedPayment !== null && row.plannedPayment !== undefined
            ? String(row.plannedPayment)
            : '',
      };
    }
    setDrafts(next);
  }, []);

  const loadPlan = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.creditCards.getPaymentPlan(card.id, 12);
      setPlan(res);
      syncDraftsFromResponse(res);
    } catch (err: any) {
      setError(err?.message || 'No se pudo cargar la planificación de pagos.');
    } finally {
      setLoading(false);
    }
  }, [card.id, syncDraftsFromResponse]);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan]);

  const parseNonNegative = useCallback(
    (raw: string): number => {
      const cleaned = raw.trim().replace(/\s+/g, '');
      if (!cleaned) return 0;
      const num =
        card.decimalPlaces === 0
          ? Number(cleaned.replace(/[^\d]/g, ''))
          : Number(cleaned.replace(',', '.'));
      if (!Number.isFinite(num) || num < 0) return 0;
      return roundCreditCardMoney(num, card.decimalPlaces);
    },
    [card.decimalPlaces],
  );

  const isDirty = useMemo(() => {
    if (!plan) return false;
    return plan.rows.some((row) => {
      const d = drafts[row.duePeriod];
      if (!d) return false;
      const usageVal = parseNonNegative(d.plannedUsage);
      const payVal = d.plannedPayment.trim().length > 0 ? parseNonNegative(d.plannedPayment) : null;
      return usageVal !== row.plannedUsage || payVal !== row.plannedPayment;
    });
  }, [plan, drafts, parseNonNegative]);

  // Live cascade preview matching backend logic so Saldo financiado & Estado update immediately
  const liveRows = useMemo<ComputedPlanRow[]>(() => {
    if (!plan) return [];
    const decimals = card.decimalPlaces;

    if (!isDirty) {
      return plan.rows.map((row) => ({
        baseRow: row,
        debtOfMonth: row.debtOfMonth,
        endingFinanced: row.endingFinanced,
        effectivePayment: row.effectivePayment,
        plannedUsage: row.plannedUsage,
        statusLabel: row.statusLabel,
        usageEdited: false,
        paymentEdited: false,
      }));
    }

    let carryFinanced = 0;
    let carryPlannedUsage = 0;

    return plan.rows.map((row) => {
      const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
      const plannedUsage = parseNonNegative(d.plannedUsage);
      const plannedPayment =
        d.plannedPayment.trim().length > 0 ? parseNonNegative(d.plannedPayment) : null;

      const debtOfMonth = roundCreditCardMoney(
        Math.max(0, carryFinanced + carryPlannedUsage + row.baseDue),
        decimals,
      );
      const effectivePayment =
        plannedPayment !== null
          ? roundCreditCardMoney(Math.min(debtOfMonth, plannedPayment), decimals)
          : debtOfMonth;
      const settled = Math.max(effectivePayment, row.paidAfterClosing);
      const endingFinanced = roundCreditCardMoney(Math.max(0, debtOfMonth - settled), decimals);
      const effectivePlannedUsage =
        row.periodStatus === 'ACTUAL'
          ? roundCreditCardMoney(Math.max(0, plannedUsage - row.realCardPurchasesInMonth), decimals)
          : plannedUsage;
      const projectedTotalBalance = roundCreditCardMoney(
        endingFinanced + effectivePlannedUsage + row.futureInstallmentsCapital,
        decimals,
      );

      const exceedsLimit =
        plan.creditLimit !== null &&
        plan.creditLimit > 0 &&
        projectedTotalBalance > plan.creditLimit + CREDIT_CARD_BALANCE_TOLERANCE;

      const statusLabel: CreditCardPaymentPlanRowDto['statusLabel'] = exceedsLimit
        ? 'EXCEEDS_LIMIT'
        : endingFinanced > CREDIT_CARD_BALANCE_TOLERANCE
          ? 'FINANCED'
          : 'TOTALERO';

      carryFinanced = endingFinanced;
      carryPlannedUsage = effectivePlannedUsage;

      return {
        baseRow: row,
        debtOfMonth,
        endingFinanced,
        effectivePayment,
        plannedUsage,
        statusLabel,
        usageEdited: plannedUsage !== row.plannedUsage,
        paymentEdited: plannedPayment !== row.plannedPayment,
      };
    });
  }, [plan, drafts, isDirty, card.decimalPlaces, parseNonNegative]);

  const liveTotals = useMemo(() => {
    const decimals = card.decimalPlaces;
    const totalUsage = roundCreditCardMoney(
      liveRows.reduce((sum, r) => sum + r.plannedUsage, 0),
      decimals,
    );
    const totalPayments = roundCreditCardMoney(
      liveRows.reduce((sum, r) => sum + r.effectivePayment, 0),
      decimals,
    );
    return { totalUsage, totalPayments };
  }, [liveRows, card.decimalPlaces]);

  const handleSave = async () => {
    if (!plan) return;
    setSaving(true);
    setError('');
    setSaveMessage('');
    try {
      const items = plan.rows.map((row) => {
        const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
        return {
          duePeriod: row.duePeriod,
          plannedUsage: parseNonNegative(d.plannedUsage),
          plannedPayment:
            d.plannedPayment.trim().length > 0 ? parseNonNegative(d.plannedPayment) : null,
        };
      });
      const updated = await api.creditCards.upsertPaymentPlan(card.id, {
        items,
        resetToTotalero: false,
      });
      setPlan(updated);
      syncDraftsFromResponse(updated);
      setSaveMessage('Planificación guardada y actualizada en tu Caja Proyectada.');
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar la planificación.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetFullPayment = async () => {
    setSaving(true);
    setError('');
    setSaveMessage('');
    try {
      const updated = await api.creditCards.upsertPaymentPlan(card.id, {
        items: [],
        resetToTotalero: true,
      });
      setPlan(updated);
      syncDraftsFromResponse(updated);
      setSaveMessage('Planificación restablecida a pago total cada mes.');
    } catch (err: any) {
      setError(err?.message || 'No se pudo restablecer la planificación.');
    } finally {
      setSaving(false);
    }
  };

  const handleDiscard = () => {
    if (!plan) return;
    syncDraftsFromResponse(plan);
    setSaveMessage('');
    setError('');
  };

  const renderStatusBadge = (statusLabel: CreditCardPaymentPlanRowDto['statusLabel']) => {
    if (statusLabel === 'EXCEEDS_LIMIT') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
          Supera límite
        </span>
      );
    }
    if (statusLabel === 'FINANCED') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/80 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300">
          Financiado
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
        Pago total
      </span>
    );
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 space-y-4 animate-pulse">
        <div className="h-6 w-72 rounded-lg bg-muted" />
        <div className="h-48 rounded-lg bg-muted" />
      </div>
    );
  }

  if (!plan) {
    return (
      <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 text-xs text-rose-700 dark:text-rose-300">
        {error || 'No se pudo cargar la planificación de pagos.'}
      </div>
    );
  }

  return (
    <div className={cn('space-y-4', isDirty && 'pb-24')}>
      {/* Header & Explanation */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-foreground">
            Planificación de pagos (12 meses)
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed max-w-3xl">
            Estima cuánto vas a gastar con la tarjeta y cuánto planeas pagar cada mes para
            reflejarlo en tu <strong className="text-foreground">Caja Proyectada</strong>. Si dejas
            el pago vacío, asumimos que pagas el total del mes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetFullPayment()}
            className={CC_BTN_SECONDARY}
          >
            <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />
            <span>Pagar todo al día</span>
          </button>

          <button
            type="button"
            disabled={saving || !isDirty}
            onClick={() => void handleSave()}
            className={CC_BTN_PRIMARY}
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Guardando...' : 'Guardar planificación'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      {saveMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 flex items-center gap-2 text-xs font-medium text-emerald-800 dark:text-emerald-300"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{saveMessage}</span>
        </div>
      )}

      {/* Warnings */}
      {plan.warnings.length > 0 && (
        <div
          data-testid="payment-plan-warnings"
          className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-4 space-y-1.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Avisos sobre tu planificación</span>
          </div>
          <ul className="space-y-1 text-xs text-amber-800 dark:text-amber-300 pl-6 list-disc">
            {plan.warnings.map((w, idx) => (
              <li key={`${w.code}-${w.duePeriod}-${idx}`}>{w.message}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Desktop 12-Month Table */}
      <div className="hidden md:block rounded-xl border border-border bg-card shadow-xs overflow-hidden">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-border/70 bg-muted/30 text-muted-foreground font-semibold">
              <th className="py-3 px-4">Vencimiento</th>
              <th className="py-3 px-4 text-right">A pagar</th>
              <th className="py-3 px-4 text-right">Consumos estimados</th>
              <th className="py-3 px-4 text-right">Pago planificado</th>
              <th className="py-3 px-4 text-right">Saldo financiado</th>
              <th className="py-3 px-4">Estado</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70 text-sm">
            {liveRows.map((item) => {
              const row = item.baseRow;
              const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
              const inputMode = card.decimalPlaces === 0 ? 'numeric' : 'decimal';

              return (
                <tr key={row.duePeriod} className="hover:bg-muted/20 transition-colors">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">{row.duePeriodLabel}</span>
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-full text-xs font-medium border',
                          row.periodStatus === 'ACTUAL'
                            ? 'bg-indigo-50/80 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60'
                            : 'bg-muted/60 text-muted-foreground border-border/70',
                        )}
                      >
                        {row.periodStatus === 'ACTUAL' ? 'Mes actual' : 'Proyectado'}
                      </span>
                    </div>
                    {row.periodStatus === 'ACTUAL' && row.paidAfterClosing > 0 && (
                      <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                        Ya pagado: {formatCurrency(row.paidAfterClosing, currency)}
                      </div>
                    )}
                    {row.periodStatus === 'ACTUAL' && row.realCardPurchasesInMonth > 0 && (
                      <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                        Consumo real del mes:{' '}
                        {formatCurrency(row.realCardPurchasesInMonth, currency)}
                      </div>
                    )}
                  </td>

                  <td className="py-3 px-4 text-right font-bold tracking-tight tabular-nums text-foreground whitespace-nowrap">
                    {formatCurrency(item.debtOfMonth, currency)}
                  </td>

                  <td className="py-2.5 px-4 text-right">
                    <input
                      type="text"
                      inputMode={inputMode}
                      aria-label={`Consumos estimados ${row.duePeriodLabel}`}
                      placeholder="0"
                      value={d.plannedUsage}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [row.duePeriod]: {
                            ...(prev[row.duePeriod] || { plannedPayment: '' }),
                            plannedUsage: e.target.value,
                          },
                        }))
                      }
                      className={cn(
                        'w-36 min-h-11 rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-1.5 text-sm text-right font-bold tracking-tight tabular-nums text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring transition',
                        item.usageEdited
                          ? 'border-indigo-400 dark:border-indigo-500'
                          : 'border-border',
                      )}
                    />
                  </td>

                  <td className="py-2.5 px-4 text-right">
                    <input
                      type="text"
                      inputMode={inputMode}
                      aria-label={`Pago planificado ${row.duePeriodLabel}`}
                      placeholder={`Pago total (${formatCurrency(item.debtOfMonth, currency)})`}
                      value={d.plannedPayment}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [row.duePeriod]: {
                            ...(prev[row.duePeriod] || { plannedUsage: '' }),
                            plannedPayment: e.target.value,
                          },
                        }))
                      }
                      className={cn(
                        'w-48 min-h-11 rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-1.5 text-sm text-right font-bold tracking-tight tabular-nums text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring transition',
                        item.paymentEdited
                          ? 'border-indigo-400 dark:border-indigo-500'
                          : 'border-border',
                      )}
                    />
                  </td>

                  <td
                    data-testid={`ending-financed-${row.duePeriod}`}
                    className="py-3 px-4 text-right font-bold tracking-tight tabular-nums text-foreground whitespace-nowrap"
                  >
                    {formatCurrency(item.endingFinanced, currency)}
                  </td>

                  <td className="py-3 px-4 whitespace-nowrap">
                    {renderStatusBadge(item.statusLabel)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards (Zero Horizontal Scroll) */}
      <div className="md:hidden space-y-3">
        {liveRows.map((item) => {
          const row = item.baseRow;
          const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
          const inputMode = card.decimalPlaces === 0 ? 'numeric' : 'decimal';

          return (
            <div
              key={row.duePeriod}
              className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm font-semibold text-foreground truncate">
                    {row.duePeriodLabel}
                  </span>
                  <span
                    className={cn(
                      'px-2 py-0.5 rounded-full text-xs font-medium border',
                      row.periodStatus === 'ACTUAL'
                        ? 'bg-indigo-50/80 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60'
                        : 'bg-muted/60 text-muted-foreground border-border/70',
                    )}
                  >
                    {row.periodStatus === 'ACTUAL' ? 'Mes actual' : 'Proyectado'}
                  </span>
                </div>
                {renderStatusBadge(item.statusLabel)}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-muted-foreground">A pagar</div>
                  <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
                    {formatCurrency(item.debtOfMonth, currency)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-muted-foreground">Saldo financiado</div>
                  <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
                    {formatCurrency(item.endingFinanced, currency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor={`mob-usage-${row.duePeriod}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Consumos estimados
                  </label>
                  <input
                    id={`mob-usage-${row.duePeriod}`}
                    type="text"
                    inputMode={inputMode}
                    placeholder="0"
                    value={d.plannedUsage}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [row.duePeriod]: {
                          ...(prev[row.duePeriod] || { plannedPayment: '' }),
                          plannedUsage: e.target.value,
                        },
                      }))
                    }
                    className={cn(
                      'w-full min-h-11 rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 text-sm text-right font-bold tracking-tight tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      item.usageEdited
                        ? 'border-indigo-400 dark:border-indigo-500'
                        : 'border-border',
                    )}
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`mob-pay-${row.duePeriod}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Pago planificado
                  </label>
                  <input
                    id={`mob-pay-${row.duePeriod}`}
                    type="text"
                    inputMode={inputMode}
                    placeholder={`Pago total (${formatCurrency(item.debtOfMonth, currency)})`}
                    value={d.plannedPayment}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [row.duePeriod]: {
                          ...(prev[row.duePeriod] || { plannedUsage: '' }),
                          plannedPayment: e.target.value,
                        },
                      }))
                    }
                    className={cn(
                      'w-full min-h-11 rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 text-sm text-right font-bold tracking-tight tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      item.paymentEdited
                        ? 'border-indigo-400 dark:border-indigo-500'
                        : 'border-border',
                    )}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Summary Footer */}
      <div className="rounded-xl border border-border/70 bg-muted/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>Resumen de los próximos {plan.monthsCount} meses</span>
        </div>
        <div className="font-bold tracking-tight tabular-nums text-foreground">
          {formatCurrency(liveTotals.totalUsage, currency)} en consumos estimados ·{' '}
          {formatCurrency(liveTotals.totalPayments, currency)} en pagos planificados
        </div>
      </div>

      {/* Sticky Unsaved Changes Bar */}
      {isDirty && (
        <div
          data-testid="payment-plan-dirty-bar"
          className="fixed bottom-16 lg:bottom-4 left-4 right-4 lg:left-auto lg:right-8 z-30 max-w-xl lg:ml-auto rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-card/95 backdrop-blur-xs shadow-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <span className="text-xs font-semibold text-foreground">
            Tienes cambios sin guardar en tu planificación.
          </span>
          <div className="flex items-center justify-end gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={handleDiscard}
              className={CC_BTN_SECONDARY}
            >
              Descartar
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className={CC_BTN_PRIMARY}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Guardando...' : 'Guardar cambios'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
