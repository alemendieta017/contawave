'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  AccountType,
  buildCreditCardCycleWindows,
  CancelPendingInstallmentsRequest,
  comparePeriods,
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
  CreditCardStatementSummaryDto,
  formatStatementPeriodLabel,
  parseMoneyNumber,
  resolvePeriodForDate,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AlertCircle, FastForward, RotateCcw, X } from 'lucide-react';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import { MoneyInput } from '../ui/MoneyInput';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_ICON_BADGE,
  CC_INPUT_CLASS,
  CC_MODAL_CARD,
  CC_MODAL_OVERLAY,
  CC_TILE_ACTIVE,
  CC_TILE_INACTIVE,
  getTodayLocalIso,
} from './credit-card-ui';

export interface CancelPendingInstallmentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  cycles: CreditCardStatementSummaryDto[];
  plan: CreditCardInstallmentPlanDto;
  currency: CurrencyInfo;
  accounts: AccountOption[];
  onSubmit: (planId: string, payload: CancelPendingInstallmentsRequest) => Promise<void>;
}

export function CancelPendingInstallmentsModal({
  isOpen,
  onClose,
  card,
  cycles,
  plan,
  currency,
  accounts,
  onSubmit,
}: CancelPendingInstallmentsModalProps) {
  const decimals = currency.decimalPlaces ?? 0;
  const [mode, setMode] = useState<'REFUND' | 'ACCELERATE'>('REFUND');
  const [effectiveDate, setEffectiveDate] = useState(getTodayLocalIso);
  const [includeBilledCapital, setIncludeBilledCapital] = useState(false);
  const [counterpartAccountId, setCounterpartAccountId] = useState(plan.categoryAccountId);
  const [feeAmountStr, setFeeAmountStr] = useState('');
  const [feeExpenseAccountId, setFeeExpenseAccountId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setMode('REFUND');
    setEffectiveDate(getTodayLocalIso());
    setIncludeBilledCapital(false);
    setCounterpartAccountId(plan.categoryAccountId);
    setFeeAmountStr('');
    setFeeExpenseAccountId('');
    setError('');
  }, [isOpen, plan.categoryAccountId]);

  const preview = useMemo(() => {
    const todayIso = getTodayLocalIso();
    const windows = buildCreditCardCycleWindows({
      openingDate: card.openingDate,
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      todayIso,
      persistedStatements: cycles.map((c) => ({
        id: c.id,
        statementPeriod: c.period,
        closingDate: c.closingDate,
        dueDate: c.dueDate,
        nextClosingDate: c.nextClosingDate,
        nextDueDate: c.nextDueDate,
        minimumPayment: c.minimumPayment,
        closingCharges: c.closingCharges,
        closingChargesTransactionId: c.closingChargesTransactionId,
        balanceAdjustmentMeta: c.balanceAdjustmentMeta,
        balanceAdjustmentTransactionId: c.balanceAdjustmentTransactionId,
        balanceAdjustmentAmount: c.balanceAdjustment,
      })),
      earliestMovementDate: effectiveDate,
    });
    const targetPeriod = resolvePeriodForDate(effectiveDate, windows);
    const scheduled = plan.installments.filter((i) => i.status === 'SCHEDULED');
    const billedRows = scheduled.filter(
      (i) => comparePeriods(i.targetStatementPeriod, targetPeriod) <= 0,
    );
    const futureRows = scheduled.filter(
      (i) => comparePeriods(i.targetStatementPeriod, targetPeriod) > 0,
    );
    const billedCapital = roundCreditCardMoney(
      billedRows.reduce((sum, i) => sum + Number(i.principalAmount), 0),
      decimals,
    );
    const futureCapital = roundCreditCardMoney(
      futureRows.reduce((sum, i) => sum + Number(i.principalAmount), 0),
      decimals,
    );
    const refundAmount = includeBilledCapital ? Number(plan.totalCapital) : futureCapital;

    return {
      targetPeriod,
      futureCount: futureRows.length,
      billedCapital,
      futureCapital,
      refundAmount: roundCreditCardMoney(refundAmount, decimals),
    };
  }, [
    card.openingDate,
    card.defaultClosingDay,
    card.defaultDueDay,
    cycles,
    effectiveDate,
    plan.installments,
    plan.totalCapital,
    includeBilledCapital,
    decimals,
  ]);

  if (!isOpen) return null;

  const parsedFee = parseMoneyNumber(feeAmountStr, decimals);
  const feeAmount =
    parsedFee !== null && Number.isFinite(parsedFee) && parsedFee > 0
      ? roundCreditCardMoney(parsedFee, decimals)
      : 0;

  const handleConfirm = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');

    if (mode === 'ACCELERATE' && preview.futureCount === 0) {
      setError('No hay cuotas futuras posteriores al resumen seleccionado para adelantar.');
      return;
    }
    if (
      mode === 'REFUND' &&
      preview.futureCount === 0 &&
      !(includeBilledCapital && preview.billedCapital > 0)
    ) {
      setError('No hay cuotas pendientes ni capital disponible para devolver.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(plan.id, {
        mode,
        effectiveDate,
        includeBilledCapital: mode === 'REFUND' ? includeBilledCapital : false,
        counterpartAccountId:
          mode === 'REFUND' ? counterpartAccountId || plan.categoryAccountId : null,
        feeAmount: mode === 'ACCELERATE' ? feeAmount : 0,
        feeExpenseAccountId:
          mode === 'ACCELERATE' && feeAmount > 0 ? feeExpenseAccountId || null : null,
      });
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudieron cancelar las cuotas pendientes.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-pending-modal-title"
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-xl')}>
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className={CC_ICON_BADGE}>
              {mode === 'REFUND' ? (
                <RotateCcw className="w-4 h-4" />
              ) : (
                <FastForward className="w-4 h-4" />
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="cancel-pending-modal-title"
                className="text-base font-semibold text-foreground truncate"
              >
                Cancelar cuotas pendientes
              </h2>
              <p className="text-xs text-muted-foreground truncate">{plan.description}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleConfirm(e)} className="flex flex-col min-h-0 flex-1">
          <div className="p-5 space-y-4 overflow-y-auto">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2.5 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* 2-mode tile selector */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setMode('REFUND')}
                className={cn(
                  'p-3.5 rounded-xl border text-left transition cursor-pointer space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  mode === 'REFUND' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
                )}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <RotateCcw className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>Devolución / cancelación</span>
                </div>
                <p className="text-xs text-muted-foreground leading-snug">
                  El comercio canceló o devolvió la compra y reduce tu deuda.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setMode('ACCELERATE')}
                className={cn(
                  'p-3.5 rounded-xl border text-left transition cursor-pointer space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  mode === 'ACCELERATE' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
                )}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <FastForward className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                  <span>Adelantar al resumen actual</span>
                </div>
                <p className="text-xs text-muted-foreground leading-snug">
                  Pasa el capital pendiente a este resumen y frena cuotas futuras.
                </p>
              </button>
            </div>

            {/* Effective date */}
            <div className="space-y-1.5">
              <label
                htmlFor="cancel-pending-date"
                className="block text-xs font-semibold text-foreground"
              >
                Fecha efectiva
              </label>
              <input
                id="cancel-pending-date"
                type="date"
                required
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                className={cn(CC_INPUT_CLASS, 'tabular-nums')}
              />
              <p className="text-xs text-muted-foreground">
                Impactará en el resumen de {formatStatementPeriodLabel(preview.targetPeriod)}.
              </p>
            </div>

            {/* Live impact summary */}
            <div className="rounded-xl border border-border/80 bg-muted/30 p-3.5 grid grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-muted-foreground">Cuotas futuras a cancelar</div>
                <div className="text-sm font-bold tracking-tight tabular-nums text-foreground mt-0.5">
                  {preview.futureCount} ({formatCurrency(preview.futureCapital, currency)})
                </div>
              </div>
              <div className="text-right">
                <div className="text-muted-foreground">
                  {mode === 'REFUND' ? 'Crédito a favor en tarjeta' : 'Capital que pasa al resumen'}
                </div>
                <div className="text-sm font-bold tracking-tight tabular-nums text-foreground mt-0.5">
                  {formatCurrency(
                    mode === 'REFUND' ? preview.refundAmount : preview.futureCapital,
                    currency,
                  )}
                </div>
              </div>
            </div>

            {mode === 'REFUND' ? (
              <div className="space-y-3">
                <label className="flex items-start gap-2.5 text-xs text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeBilledCapital}
                    onChange={(e) => setIncludeBilledCapital(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded border-border accent-indigo-600"
                  />
                  <span>
                    Incluir también el capital ya facturado (
                    <strong className="tabular-nums">
                      {formatCurrency(preview.billedCapital, currency)}
                    </strong>
                    )
                  </span>
                </label>

                <AccountPickerSheet
                  accounts={accounts.filter((a) => !a.isCashOrBank)}
                  selectedAccountId={counterpartAccountId}
                  onSelect={(acc) => setCounterpartAccountId(acc.id)}
                  label="Categoría o cuenta de origen"
                  placeholder="Seleccionar categoría..."
                  baseCurrency={currency}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="cancel-pending-fee"
                    className="block text-xs font-semibold text-foreground"
                  >
                    Comisión bancaria por adelanto (opcional)
                  </label>
                  <MoneyInput
                    id="cancel-pending-fee"
                    decimalPlaces={decimals}
                    currencySymbol={currency.symbol}
                    value={feeAmountStr}
                    onValueChange={(raw) => setFeeAmountStr(raw)}
                    placeholder="0"
                    className={CC_INPUT_CLASS}
                  />
                </div>

                {feeAmount > 0 && (
                  <AccountPickerSheet
                    accounts={accounts}
                    selectedAccountId={feeExpenseAccountId}
                    onSelect={(acc) => setFeeExpenseAccountId(acc.id)}
                    allowedTypes={[AccountType.EXPENSE]}
                    label="Categoría de gasto para la comisión (opcional)"
                    placeholder="Intereses de Tarjeta por defecto"
                    prioritizeFinancialExpenses
                    baseCurrency={currency}
                  />
                )}
              </div>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-border bg-muted/20 flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className={CC_BTN_SECONDARY}
            >
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className={CC_BTN_PRIMARY}>
              <span>{submitting ? 'Procesando...' : 'Confirmar'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
