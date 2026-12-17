'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, RotateCcw, Save } from 'lucide-react';
import {
  CreditCardListItemDto,
  CreditCardPaymentPlanResponse,
  CreditCardPaymentPlanRowDto,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { api } from '../../services/api';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';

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
      setSaveMessage('Planificación guardada y sincronizada con el Rolling Forecast.');
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar la planificación.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetTotalero = async () => {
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
      setSaveMessage('Planificación restablecida a Modo Totalero (100%).');
    } catch (err: any) {
      setError(err?.message || 'No se pudo restablecer a Totalero.');
    } finally {
      setSaving(false);
    }
  };

  const renderStatusBadge = (row: CreditCardPaymentPlanRowDto) => {
    if (row.statusLabel === 'EXCEEDS_LIMIT') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
          Supera línea
        </span>
      );
    }
    if (row.statusLabel === 'FINANCED') {
      return (
        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-border bg-secondary text-secondary-foreground">
          Financiado
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-300">
        Totalero ✓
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
      <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-xs text-destructive">
        {error || 'No se pudo cargar la planificación de pagos.'}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Explanation */}
      <div className="rounded-xl border border-border bg-card p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-xs">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold text-foreground">
            Planificación de Pagos (12 meses)
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed max-w-3xl">
            Define tu <strong className="text-foreground">Uso Previsto (+)</strong> mensual para
            compensar gastos presupuestados en Q2 y tus{' '}
            <strong className="text-foreground">Pagos Planeados (-)</strong> para proyectar la
            salida real de efectivo en el Rolling Forecast. Si dejas el pago vacío, opera en{' '}
            <strong className="text-foreground">Modo Totalero (100%)</strong> sin estimaciones
            artificiales de interés rotativo.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleResetTotalero()}
            className="inline-flex items-center gap-1.5 min-h-11 px-3.5 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Resetear a Totalero (100%)</span>
          </button>

          <button
            type="button"
            disabled={saving || !isDirty}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 min-h-11 px-4 py-2 rounded-lg bg-brand-gradient text-white text-xs font-semibold shadow-brand-glow-sm hover:opacity-95 transition cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Guardando...' : 'Guardar planificación'}</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs font-medium text-destructive"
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

      {/* Soft Non-Blocking Warnings */}
      {plan.warnings.length > 0 && (
        <div
          data-testid="payment-plan-warnings"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 space-y-1.5"
        >
          <div className="flex items-center gap-2 text-xs font-semibold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Alertas informativas de tu planificación (no bloqueantes)</span>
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
            <tr className="border-b border-border bg-muted/40 text-muted-foreground font-semibold">
              <th className="py-3 px-4">Mes (Venc.)</th>
              <th className="py-3 px-4 text-right">Deuda del Mes</th>
              <th className="py-3 px-4 text-right">Uso Previsto (+)</th>
              <th className="py-3 px-4 text-right">Pagos Planeados (-)</th>
              <th className="py-3 px-4 text-right">Saldo Financiado</th>
              <th className="py-3 px-4">Estado / Línea</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border text-sm">
            {plan.rows.map((row) => {
              const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
              const inputMode = card.decimalPlaces === 0 ? 'numeric' : 'decimal';

              return (
                <tr key={row.duePeriod} className="hover:bg-muted/20 transition-colors">
                  <td className="py-3 px-4 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-foreground">{row.duePeriodLabel}</span>
                      <span
                        className={cn(
                          'px-2 py-0.5 rounded-full text-xs font-semibold border',
                          row.periodStatus === 'ACTUAL'
                            ? 'bg-secondary text-secondary-foreground border-border'
                            : 'bg-muted text-muted-foreground border-border',
                        )}
                      >
                        {row.periodStatus}
                      </span>
                    </div>
                    {row.periodStatus === 'ACTUAL' && row.paidAfterClosing > 0 && (
                      <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                        Ya pagado: {formatCurrency(row.paidAfterClosing, currency)}
                      </div>
                    )}
                    {row.periodStatus === 'ACTUAL' && row.realCardPurchasesInMonth > 0 && (
                      <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                        Consumo real mes: {formatCurrency(row.realCardPurchasesInMonth, currency)}
                      </div>
                    )}
                  </td>

                  <td className="py-3 px-4 text-right font-bold tracking-tight tabular-nums text-foreground whitespace-nowrap">
                    {formatCurrency(row.debtOfMonth, currency)}
                  </td>

                  <td className="py-2.5 px-4 text-right">
                    <input
                      type="text"
                      inputMode={inputMode}
                      aria-label={`Uso previsto ${row.duePeriodLabel}`}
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
                      className="w-36 min-h-11 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-right font-bold tracking-tight tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </td>

                  <td className="py-2.5 px-4 text-right">
                    <input
                      type="text"
                      inputMode={inputMode}
                      aria-label={`Pago planeado ${row.duePeriodLabel}`}
                      placeholder={`Totalero (${formatCurrency(row.debtOfMonth, currency)})`}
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
                      className="w-44 min-h-11 rounded-lg border border-border bg-background px-3 py-1.5 text-sm text-right font-bold tracking-tight tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </td>

                  <td className="py-3 px-4 text-right font-bold tracking-tight tabular-nums text-foreground whitespace-nowrap">
                    {formatCurrency(row.endingFinanced, currency)}
                  </td>

                  <td className="py-3 px-4 whitespace-nowrap">{renderStatusBadge(row)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards (Zero Horizontal Scroll) */}
      <div className="md:hidden space-y-3">
        {plan.rows.map((row) => {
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
                  <span className="px-2 py-0.5 rounded-full text-xs font-semibold border border-border bg-secondary text-secondary-foreground">
                    {row.periodStatus}
                  </span>
                </div>
                {renderStatusBadge(row)}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <div className="text-muted-foreground">Deuda del Mes</div>
                  <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
                    {formatCurrency(row.debtOfMonth, currency)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-muted-foreground">Saldo Financiado</div>
                  <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
                    {formatCurrency(row.endingFinanced, currency)}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label
                    htmlFor={`mob-usage-${row.duePeriod}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Uso Previsto (+)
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
                    className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-right font-bold tracking-tight tabular-nums text-foreground"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`mob-pay-${row.duePeriod}`}
                    className="block text-xs font-semibold text-muted-foreground"
                  >
                    Pagos Planeados (-)
                  </label>
                  <input
                    id={`mob-pay-${row.duePeriod}`}
                    type="text"
                    inputMode={inputMode}
                    placeholder={`Totalero (${formatCurrency(row.debtOfMonth, currency)})`}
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
                    className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-right font-bold tracking-tight tabular-nums text-foreground"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Summary Footer */}
      <div className="rounded-xl border border-border bg-muted/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 text-muted-foreground">
          <Info className="w-4 h-4 shrink-0" />
          <span>Resumen del horizonte ({plan.monthsCount} meses)</span>
        </div>
        <div className="font-bold tracking-tight tabular-nums text-foreground">
          +{formatCurrency(plan.summary.totalPlannedUsageNative, currency)} uso previsto · -
          {formatCurrency(plan.summary.totalPlannedPaymentsNative, currency)} pagos planeados
        </div>
      </div>
    </div>
  );
}
