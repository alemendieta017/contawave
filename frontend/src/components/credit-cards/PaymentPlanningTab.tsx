'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, RotateCcw, Save } from 'lucide-react';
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

  const updateDraftField = (duePeriod: string, field: keyof DraftRowValues, raw: string) => {
    setDrafts((prev) => {
      const current = prev[duePeriod] || { plannedUsage: '', plannedPayment: '' };
      return {
        ...prev,
        [duePeriod]: { ...current, [field]: raw },
      };
    });
  };

  const renderPlanMoneyInput = (params: {
    id?: string;
    ariaLabel?: string;
    duePeriod: string;
    field: keyof DraftRowValues;
    placeholder: string;
    value: string;
    edited: boolean;
    className: string;
  }) => (
    <MoneyInput
      id={params.id}
      decimalPlaces={card.decimalPlaces}
      aria-label={params.ariaLabel}
      placeholder={params.placeholder}
      value={params.value}
      onValueChange={(raw) => updateDraftField(params.duePeriod, params.field, raw)}
      className={cn(
        'rounded-lg border bg-slate-50/70 dark:bg-slate-950/50 text-sm text-right font-bold tracking-tight text-foreground placeholder:font-normal placeholder:text-muted-foreground/60 outline-none focus-visible:ring-2 focus-visible:ring-ring transition',
        params.className,
        params.edited ? 'border-indigo-400 dark:border-indigo-500' : 'border-border',
      )}
    />
  );

  const renderCreditAppliedHint = (row: CreditCardPaymentPlanRowDto) => {
    if (row.creditApplied <= 0) return null;
    return (
      <div className="text-xs text-muted-foreground tabular-nums leading-snug mt-0.5 md:max-w-36 md:ml-auto">
        {row.debtOfMonth === 0
          ? `Cubierto con adelanto (−${formatCurrency(row.creditApplied, currency)})`
          : `−${formatCurrency(row.creditApplied, currency)} de adelanto`}
      </div>
    );
  };

  const formatPaymentPlaceholder = (debtOfMonth: number) =>
    debtOfMonth > 0 ? `Pago total (${formatCurrency(debtOfMonth, currency)})` : 'Pago total';

  const getActualMetaLine = (row: CreditCardPaymentPlanRowDto): string | null => {
    if (row.periodStatus !== 'ACTUAL') return null;
    const parts: string[] = [];
    if (row.paidAfterClosing > 0) {
      parts.push(`Ya pagado: ${formatCurrency(row.paidAfterClosing, currency)}`);
    }
    if (row.realCardPurchasesInMonth > 0) {
      parts.push(`Consumo real: ${formatCurrency(row.realCardPurchasesInMonth, currency)}`);
    }
    return parts.length > 0 ? parts.join(' · ') : null;
  };

  const renderStatusBadge = (row: CreditCardPaymentPlanRowDto) => {
    const { statusLabel, warnings } = row;
    let badgeClass = 'border-border/80 bg-muted/50 text-muted-foreground';
    let label = 'Pago total';

    if (statusLabel === 'EXCEEDS_LIMIT') {
      badgeClass =
        'border-amber-300/70 bg-amber-50/70 text-amber-800 dark:border-amber-700/50 dark:bg-amber-950/30 dark:text-amber-300/90';
      label = 'Supera límite';
    } else if (statusLabel === 'FINANCED') {
      badgeClass =
        'border-indigo-200/80 dark:border-indigo-800/50 bg-indigo-50/70 dark:bg-indigo-950/35 text-indigo-700 dark:text-indigo-300';
      label = 'Financiado';
    } else if (statusLabel === 'PREPAID') {
      badgeClass =
        'border-sky-200/80 bg-sky-50/70 text-sky-700 dark:border-sky-800/50 dark:bg-sky-950/30 dark:text-sky-300/90';
      label = 'Adelanto';
    }

    return (
      <div className="inline-flex items-center justify-end gap-1.5">
        {warnings.length > 0 && (
          <span
            title={warnings.map((w) => w.message).join(' · ')}
            aria-label={warnings.map((w) => w.message).join(' · ')}
            className="text-amber-600/80 dark:text-amber-400/80 shrink-0"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
          </span>
        )}
        <span
          className={cn(
            'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap',
            badgeClass,
          )}
        >
          {label}
        </span>
      </div>
    );
  };

  const renderPeriodBadge = (periodStatus: CreditCardPaymentPlanRowDto['periodStatus']) => (
    <span
      className={cn(
        'px-2 py-0.5 rounded-full text-xs font-medium border whitespace-nowrap',
        periodStatus === 'ACTUAL'
          ? 'bg-indigo-50/80 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60'
          : 'bg-muted/50 text-muted-foreground border-border/60',
      )}
    >
      {periodStatus === 'ACTUAL' ? 'Mes actual' : 'Proyectado'}
    </span>
  );

  const renderMoneyOrDash = (amount: number, emphasized = true) => {
    if (amount <= 0) {
      return <span className="tabular-nums text-muted-foreground/60">—</span>;
    }
    return (
      <span
        className={cn(
          'tabular-nums tracking-tight text-foreground',
          emphasized ? 'font-bold' : 'font-semibold',
        )}
      >
        {formatCurrency(amount, currency)}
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

  const lastRow = livePlan.rows[livePlan.rows.length - 1];
  const finalEndingFinanced = lastRow ? lastRow.endingFinanced : 0;
  const footerStatusText =
    livePlan.summary.monthsWithFinancingCount > 0
      ? `${livePlan.summary.monthsWithFinancingCount} con saldo`
      : 'Al día';

  return (
    <div className={cn('space-y-4', isDirty && 'pb-24')}>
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

      {/* Unified Planning Card */}
      <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
        {/* Header & Actions */}
        <div className="px-4 sm:px-5 py-4 border-b border-border/70 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <h2 className="text-base sm:text-lg font-semibold text-foreground">
              Planificación de pagos (12 meses)
            </h2>
            <p className="text-xs text-muted-foreground leading-relaxed max-w-2xl">
              Estima tus consumos y pagos mensuales para reflejarlos en tu{' '}
              <strong className="font-medium text-foreground">Caja Proyectada</strong>. Si dejas el
              pago vacío, se asume el pago total; el excedente pasa como adelanto al mes siguiente.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleResetFullPayment()}
              className={cn(CC_BTN_SECONDARY, 'w-full sm:w-auto sm:min-h-9')}
            >
              <RotateCcw className="w-3.5 h-3.5 text-muted-foreground" />
              <span>Pagar todo al día</span>
            </button>

            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={() => void handleSave()}
              className={cn(CC_BTN_PRIMARY, 'w-full sm:w-auto sm:min-h-9')}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Guardando...' : 'Guardar planificación'}</span>
            </button>
          </div>
        </div>

        {/* Subtle Inline Advisory Strip */}
        {livePlan.warnings.length > 0 && (
          <div
            data-testid="payment-plan-warnings"
            className="px-4 sm:px-5 py-2.5 border-b border-border/70 bg-muted/25 border-l-2 border-l-amber-500/70"
          >
            {livePlan.warnings.length === 1 ? (
              <div className="flex items-start sm:items-center gap-2 text-xs">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600/90 dark:text-amber-400/90 shrink-0 mt-0.5 sm:mt-0" />
                <p className="text-muted-foreground leading-relaxed">
                  <span className="font-medium text-foreground">Aviso:</span>{' '}
                  {livePlan.warnings[0].message}
                </p>
              </div>
            ) : (
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-2 font-medium text-foreground">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600/90 dark:text-amber-400/90 shrink-0" />
                  <span>Avisos ({livePlan.warnings.length})</span>
                </div>
                <ul className="space-y-0.5 text-muted-foreground pl-5 list-disc">
                  {livePlan.warnings.map((w, idx) => (
                    <li key={`${w.code}-${w.duePeriod}-${idx}`}>{w.message}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        {/* Desktop 12-Month Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-border/70 bg-muted/30 text-muted-foreground font-semibold">
                <th className="py-2.5 px-3.5">Vencimiento</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">A pagar</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Consumos estimados</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Pago planificado</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Saldo financiado</th>
                <th className="py-2.5 px-2.5 text-right whitespace-nowrap">Saldo a favor</th>
                <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 text-sm">
              {livePlan.rows.map((row) => {
                const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
                const edited = editedByPeriod.get(row.duePeriod) || {
                  usageEdited: false,
                  paymentEdited: false,
                };
                const actualMetaLine = getActualMetaLine(row);

                return (
                  <tr key={row.duePeriod} className="hover:bg-muted/20 transition-colors">
                    <td className="py-2 px-3.5 whitespace-nowrap">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-foreground">{row.duePeriodLabel}</span>
                        {renderPeriodBadge(row.periodStatus)}
                      </div>
                      {actualMetaLine && (
                        <div className="text-xs text-muted-foreground tabular-nums mt-0.5">
                          {actualMetaLine}
                        </div>
                      )}
                    </td>

                    <td
                      data-testid={`debt-of-month-${row.duePeriod}`}
                      className="py-2 px-2.5 text-right align-top"
                    >
                      <div
                        className={cn(
                          'tabular-nums tracking-tight whitespace-nowrap pt-1',
                          row.debtOfMonth > 0
                            ? 'font-bold text-foreground'
                            : 'font-normal text-muted-foreground/70',
                        )}
                      >
                        {formatCurrency(row.debtOfMonth, currency)}
                      </div>
                      {renderCreditAppliedHint(row)}
                    </td>

                    <td className="py-1.5 px-2.5 text-right">
                      {renderPlanMoneyInput({
                        ariaLabel: `Consumos estimados ${row.duePeriodLabel}`,
                        duePeriod: row.duePeriod,
                        field: 'plannedUsage',
                        placeholder: '0',
                        value: d.plannedUsage,
                        edited: edited.usageEdited,
                        className: 'w-full max-w-32 ml-auto h-9 px-2.5 py-1',
                      })}
                    </td>

                    <td className="py-1.5 px-2.5 text-right">
                      {renderPlanMoneyInput({
                        ariaLabel: `Pago planificado ${row.duePeriodLabel}`,
                        duePeriod: row.duePeriod,
                        field: 'plannedPayment',
                        placeholder: formatPaymentPlaceholder(row.debtOfMonth),
                        value: d.plannedPayment,
                        edited: edited.paymentEdited,
                        className: 'w-full max-w-36 ml-auto h-9 px-2.5 py-1',
                      })}
                    </td>

                    <td
                      data-testid={`ending-financed-${row.duePeriod}`}
                      className="py-2 px-2.5 text-right whitespace-nowrap"
                    >
                      {renderMoneyOrDash(row.endingFinanced)}
                    </td>

                    <td
                      data-testid={`ending-credit-${row.duePeriod}`}
                      className="py-2 px-2.5 text-right whitespace-nowrap"
                    >
                      {renderMoneyOrDash(row.endingCreditBalance)}
                    </td>

                    <td className="py-2 px-3.5 text-right whitespace-nowrap">
                      {renderStatusBadge(row)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-border bg-muted/25 text-xs">
                <td colSpan={2} className="py-2.5 px-3.5 font-semibold text-muted-foreground">
                  Total ({livePlan.monthsCount} meses)
                </td>
                <td className="py-2.5 px-2.5 text-right font-bold tracking-tight tabular-nums text-foreground whitespace-nowrap">
                  {formatCurrency(livePlan.summary.totalPlannedUsageNative, currency)}
                </td>
                <td className="py-2.5 px-2.5 text-right font-bold tracking-tight tabular-nums text-foreground whitespace-nowrap">
                  {formatCurrency(livePlan.summary.totalPlannedPaymentsNative, currency)}
                </td>
                <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  {renderMoneyOrDash(finalEndingFinanced)}
                </td>
                <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                  {renderMoneyOrDash(livePlan.summary.endingCreditBalanceNative)}
                </td>
                <td className="py-2.5 px-3.5 text-right text-muted-foreground whitespace-nowrap">
                  {footerStatusText}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        {/* Mobile Stacked List (Zero Horizontal Scroll) */}
        <div className="md:hidden divide-y divide-border/70">
          {livePlan.rows.map((row) => {
            const d = drafts[row.duePeriod] || { plannedUsage: '', plannedPayment: '' };
            const edited = editedByPeriod.get(row.duePeriod) || {
              usageEdited: false,
              paymentEdited: false,
            };
            const actualMetaLine = getActualMetaLine(row);

            return (
              <div key={row.duePeriod} className="p-4 space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-foreground whitespace-nowrap">
                      {row.duePeriodLabel}
                    </span>
                    {renderStatusBadge(row)}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {renderPeriodBadge(row.periodStatus)}
                    {actualMetaLine && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {actualMetaLine}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-muted-foreground">A pagar</div>
                    <div
                      className={cn(
                        'text-sm tabular-nums tracking-tight mt-0.5',
                        row.debtOfMonth > 0
                          ? 'font-bold text-foreground'
                          : 'font-normal text-muted-foreground/70',
                      )}
                    >
                      {formatCurrency(row.debtOfMonth, currency)}
                    </div>
                    {renderCreditAppliedHint(row)}
                  </div>
                  <div className="text-right">
                    <div className="text-muted-foreground">Financiado</div>
                    <div className="text-sm mt-0.5">{renderMoneyOrDash(row.endingFinanced)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-muted-foreground">A favor</div>
                    <div className="text-sm mt-0.5">
                      {renderMoneyOrDash(row.endingCreditBalance)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label
                      htmlFor={`mob-usage-${row.duePeriod}`}
                      className="block text-xs font-medium text-muted-foreground"
                    >
                      Consumos estimados
                    </label>
                    {renderPlanMoneyInput({
                      id: `mob-usage-${row.duePeriod}`,
                      duePeriod: row.duePeriod,
                      field: 'plannedUsage',
                      placeholder: '0',
                      value: d.plannedUsage,
                      edited: edited.usageEdited,
                      className: 'w-full min-h-11 px-3 py-2',
                    })}
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor={`mob-pay-${row.duePeriod}`}
                      className="block text-xs font-medium text-muted-foreground"
                    >
                      Pago planificado
                    </label>
                    {renderPlanMoneyInput({
                      id: `mob-pay-${row.duePeriod}`,
                      duePeriod: row.duePeriod,
                      field: 'plannedPayment',
                      placeholder: formatPaymentPlaceholder(row.debtOfMonth),
                      value: d.plannedPayment,
                      edited: edited.paymentEdited,
                      className: 'w-full min-h-11 px-3 py-2',
                    })}
                  </div>
                </div>
              </div>
            );
          })}

          {/* Mobile Summary Footer */}
          <div className="bg-muted/25 p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-muted-foreground">
                Total ({livePlan.monthsCount} meses)
              </span>
              <span className="text-muted-foreground">{footerStatusText}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="text-muted-foreground">Consumos estimados</div>
                <div className="font-bold tracking-tight tabular-nums text-foreground mt-0.5">
                  {formatCurrency(livePlan.summary.totalPlannedUsageNative, currency)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-muted-foreground">Pagos planificados</div>
                <div className="font-bold tracking-tight tabular-nums text-foreground mt-0.5">
                  {formatCurrency(livePlan.summary.totalPlannedPaymentsNative, currency)}
                </div>
              </div>
            </div>
            {livePlan.summary.endingCreditBalanceNative > 0 && (
              <div className="flex items-center justify-between pt-2 border-t border-border/60">
                <span className="text-muted-foreground">Saldo a favor final</span>
                <span className="font-bold tracking-tight tabular-nums text-foreground">
                  {formatCurrency(livePlan.summary.endingCreditBalanceNative, currency)}
                </span>
              </div>
            )}
          </div>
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
