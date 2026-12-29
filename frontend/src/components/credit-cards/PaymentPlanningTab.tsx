'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, RotateCcw, Save } from 'lucide-react';
import {
  CreditCardListItemDto,
  CreditCardPaymentPlanItemInput,
  CreditCardPaymentPlanResponse,
  CreditCardPaymentPlanRowDto,
  parseMoneyNumber,
  recalculateCreditCardPaymentPlanPreview,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { api } from '../../services/api';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import { MoneyInput } from '../ui/MoneyInput';
import { CC_BTN_PRIMARY, CC_BTN_SECONDARY } from './credit-card-ui';

export interface PaymentPlanningTabProps {
  card: CreditCardListItemDto;
  currency: CurrencyInfo;
}

interface DraftRowValues {
  plannedUsage: string;
  plannedPayment: string;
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
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo cargar la planificación de pagos.'));
    } finally {
      setLoading(false);
    }
  }, [card.id, syncDraftsFromResponse]);

  useEffect(() => {
    void loadPlan();
  }, [loadPlan]);

  const parseNonNegative = useCallback(
    (raw: string): number => {
      if (!raw || !raw.trim()) return 0;
      const num = parseMoneyNumber(raw, card.decimalPlaces, false);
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

  const draftItems = useMemo<CreditCardPaymentPlanItemInput[]>(() => {
    if (!plan) return [];
    return plan.rows.map((row) => {
      const d = drafts[row.duePeriod];
      if (!d) {
        return {
          duePeriod: row.duePeriod,
          plannedUsage: row.plannedUsage,
          plannedPayment: row.plannedPayment,
        };
      }
      return {
        duePeriod: row.duePeriod,
        plannedUsage: parseNonNegative(d.plannedUsage),
        plannedPayment:
          d.plannedPayment.trim().length > 0 ? parseNonNegative(d.plannedPayment) : null,
      };
    });
  }, [plan, drafts, parseNonNegative]);

  const livePlan = useMemo<CreditCardPaymentPlanResponse | null>(() => {
    if (!plan) return null;
    if (!isDirty) return plan;
    return recalculateCreditCardPaymentPlanPreview(plan, draftItems);
  }, [plan, isDirty, draftItems]);

  const editedByPeriod = useMemo(() => {
    const map = new Map<string, { usageEdited: boolean; paymentEdited: boolean }>();
    if (!plan) return map;
    for (let i = 0; i < plan.rows.length; i++) {
      const base = plan.rows[i];
      const item = draftItems[i];
      if (!item) continue;
      map.set(base.duePeriod, {
        usageEdited: item.plannedUsage !== base.plannedUsage,
        paymentEdited: item.plannedPayment !== base.plannedPayment,
      });
    }
    return map;
  }, [plan, draftItems]);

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
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo guardar la planificación.'));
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
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo restablecer la planificación.'));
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
    if (statusLabel === 'PREPAID') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/60 dark:bg-sky-950/40 dark:text-sky-300">
          Adelanto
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

  if (!plan || !livePlan) {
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
            el pago vacío, asumimos el pago total del mes; si ingresas un monto mayor, el excedente
            se aplica como adelanto al mes siguiente.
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
      {livePlan.warnings.length > 0 && (
        <div
          data-testid="payment-plan-warnings"
          className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-4 space-y-1.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Avisos sobre tu planificación</span>
          </div>
          <ul className="space-y-1 text-xs text-amber-800 dark:text-amber-300 pl-6 list-disc">
            {livePlan.warnings.map((w, idx) => (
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
            {livePlan.rows.map((row) => {
              const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
              const edited = editedByPeriod.get(row.duePeriod) || {
                usageEdited: false,
                paymentEdited: false,
              };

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

                  <td
                    data-testid={`debt-of-month-${row.duePeriod}`}
                    className="py-3 px-4 text-right whitespace-nowrap"
                  >
                    <div className="font-bold tracking-tight tabular-nums text-foreground">
                      {formatCurrency(row.debtOfMonth, currency)}
                    </div>
                    {row.creditApplied > 0 && (
                      <div className="text-xs text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                        {row.debtOfMonth === 0
                          ? `Cubierto con adelanto (−${formatCurrency(row.creditApplied, currency)})`
                          : `−${formatCurrency(row.creditApplied, currency)} de adelanto`}
                      </div>
                    )}
                  </td>

                  <td className="py-2.5 px-4 text-right">
                    <MoneyInput
                      decimalPlaces={card.decimalPlaces}
                      aria-label={`Consumos estimados ${row.duePeriodLabel}`}
                      placeholder="0"
                      value={d.plannedUsage}
                      onValueChange={(raw) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [row.duePeriod]: {
                            ...(prev[row.duePeriod] || { plannedPayment: '' }),
                            plannedUsage: raw,
                          },
                        }))
                      }
                      className={cn(
                        'w-36 min-h-11 rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-1.5 text-sm text-right font-bold tracking-tight text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring transition',
                        edited.usageEdited
                          ? 'border-indigo-400 dark:border-indigo-500'
                          : 'border-border',
                      )}
                    />
                  </td>

                  <td className="py-2.5 px-4 text-right">
                    <MoneyInput
                      decimalPlaces={card.decimalPlaces}
                      aria-label={`Pago planificado ${row.duePeriodLabel}`}
                      placeholder={`Pago total (${formatCurrency(row.debtOfMonth, currency)})`}
                      value={d.plannedPayment}
                      onValueChange={(raw) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [row.duePeriod]: {
                            ...(prev[row.duePeriod] || { plannedUsage: '' }),
                            plannedPayment: raw,
                          },
                        }))
                      }
                      className={cn(
                        'w-48 min-h-11 rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-1.5 text-sm text-right font-bold tracking-tight text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring transition',
                        edited.paymentEdited
                          ? 'border-indigo-400 dark:border-indigo-500'
                          : 'border-border',
                      )}
                    />
                  </td>

                  <td
                    data-testid={`ending-financed-${row.duePeriod}`}
                    className="py-3 px-4 text-right whitespace-nowrap"
                  >
                    <div className="font-bold tracking-tight tabular-nums text-foreground">
                      {formatCurrency(row.endingFinanced, currency)}
                    </div>
                    {row.endingCreditBalance > 0 && (
                      <div className="text-xs text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                        A favor: {formatCurrency(row.endingCreditBalance, currency)}
                      </div>
                    )}
                  </td>

                  <td className="py-3 px-4 whitespace-nowrap">
                    {renderStatusBadge(row.statusLabel)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards (Zero Horizontal Scroll) */}
      <div className="md:hidden space-y-3">
        {livePlan.rows.map((row) => {
          const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
          const edited = editedByPeriod.get(row.duePeriod) || {
            usageEdited: false,
            paymentEdited: false,
          };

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
                {renderStatusBadge(row.statusLabel)}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-muted-foreground">A pagar</div>
                  <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
                    {formatCurrency(row.debtOfMonth, currency)}
                  </div>
                  {row.creditApplied > 0 && (
                    <div className="text-xs text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                      {row.debtOfMonth === 0
                        ? `Cubierto con adelanto (−${formatCurrency(row.creditApplied, currency)})`
                        : `−${formatCurrency(row.creditApplied, currency)} de adelanto`}
                    </div>
                  )}
                </div>
                <div className="text-right">
                  <div className="text-muted-foreground">Saldo financiado</div>
                  <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
                    {formatCurrency(row.endingFinanced, currency)}
                  </div>
                  {row.endingCreditBalance > 0 && (
                    <div className="text-xs text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
                      A favor: {formatCurrency(row.endingCreditBalance, currency)}
                    </div>
                  )}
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
                  <MoneyInput
                    id={`mob-usage-${row.duePeriod}`}
                    decimalPlaces={card.decimalPlaces}
                    placeholder="0"
                    value={d.plannedUsage}
                    onValueChange={(raw) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [row.duePeriod]: {
                          ...(prev[row.duePeriod] || { plannedPayment: '' }),
                          plannedUsage: raw,
                        },
                      }))
                    }
                    className={cn(
                      'w-full min-h-11 rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 text-sm text-right font-bold tracking-tight text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      edited.usageEdited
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
                  <MoneyInput
                    id={`mob-pay-${row.duePeriod}`}
                    decimalPlaces={card.decimalPlaces}
                    placeholder={`Pago total (${formatCurrency(row.debtOfMonth, currency)})`}
                    value={d.plannedPayment}
                    onValueChange={(raw) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [row.duePeriod]: {
                          ...(prev[row.duePeriod] || { plannedUsage: '' }),
                          plannedPayment: raw,
                        },
                      }))
                    }
                    className={cn(
                      'w-full min-h-11 rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 text-sm text-right font-bold tracking-tight text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      edited.paymentEdited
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
          <span>Resumen de los próximos {livePlan.monthsCount} meses</span>
        </div>
        <div className="font-bold tracking-tight tabular-nums text-foreground">
          {formatCurrency(livePlan.summary.totalPlannedUsageNative, currency)} en consumos estimados
          · {formatCurrency(livePlan.summary.totalPlannedPaymentsNative, currency)} en pagos
          planificados
          {livePlan.summary.endingCreditBalanceNative > 0 && (
            <>
              {' '}
              · Saldo a favor final:{' '}
              {formatCurrency(livePlan.summary.endingCreditBalanceNative, currency)}
            </>
          )}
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
