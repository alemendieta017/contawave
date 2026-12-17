'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  AccountType,
  buildCreditCardCycleWindows,
  comparePeriods,
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
  CreditCardStatementSummaryDto,
  resolvePeriodForDate,
} from '@sistema-contable/shared';
import { formatCurrency, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { getTodayLocalIso } from './credit-card-ui';

export interface RefundInstallmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  cycles: CreditCardStatementSummaryDto[];
  plan: CreditCardInstallmentPlanDto | null;
  currency: CurrencyInfo;
  accounts: AccountOption[];
  onSubmit: (
    planId: string,
    payload: { refundDate: string; counterpartAccountId?: string | null },
  ) => Promise<void>;
}

export function RefundInstallmentModal({
  isOpen,
  onClose,
  card,
  cycles,
  plan,
  currency,
  accounts,
  onSubmit,
}: RefundInstallmentModalProps) {
  const [refundDate, setRefundDate] = useState(getTodayLocalIso());
  const [counterpartAccountId, setCounterpartAccountId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !plan) return;
    setRefundDate(getTodayLocalIso());
    setCounterpartAccountId(plan.categoryAccountId);
    setError('');
  }, [isOpen, plan]);

  const previewSplit = useMemo(() => {
    if (!plan) return { billedCapital: 0, futureCapital: 0, targetPeriod: card.activePeriod };
    const windows = buildCreditCardCycleWindows({
      openingDate: card.openingDate,
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      todayIso: refundDate || getTodayLocalIso(),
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
        balanceAdjustmentTransactionId: c.balanceAdjustmentTransactionId,
        balanceAdjustmentAmount: c.balanceAdjustment,
        balanceAdjustmentMeta: c.balanceAdjustmentMeta,
        closedAt: c.closedAt,
        closedByCatchup: c.closedByCatchup,
        needsReview: c.needsReview,
        lastClosedTotal: c.lastClosedTotal,
      })),
      earliestMovementDate: refundDate,
    });
    const targetPeriod = resolvePeriodForDate(refundDate, windows);
    const scheduled = plan.installments.filter((i) => i.status === 'SCHEDULED');
    const billedCapital = scheduled
      .filter((i) => comparePeriods(i.targetStatementPeriod, targetPeriod) <= 0)
      .reduce((s, i) => s + Number(i.principalAmount), 0);
    const futureCapital = scheduled
      .filter((i) => comparePeriods(i.targetStatementPeriod, targetPeriod) > 0)
      .reduce((s, i) => s + Number(i.principalAmount), 0);
    return { billedCapital, futureCapital, targetPeriod };
  }, [plan, refundDate, card, cycles]);

  if (!isOpen || !plan) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onSubmit(plan.id, {
        refundDate,
        counterpartAccountId: counterpartAccountId || null,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo anular el plan de cuotas.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Devolución o anulación de compra en cuotas"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="bg-card text-card-foreground border border-border rounded-t-2xl sm:rounded-xl w-full max-w-lg max-h-full flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-5 h-5 text-primary" />
            <div>
              <h2 className="text-base font-bold text-foreground">
                Devolución / Anulación de compra
              </h2>
              <p className="text-xs text-muted-foreground">{plan.description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              {error}
            </div>
          )}

          <div className="rounded-lg border border-border bg-muted/40 p-3.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Deuda liberada en Balance General:</span>
              <span className="font-bold tabular-nums text-foreground">
                -{formatCurrency(plan.totalCapital, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                Crédito a Reintegros en {previewSplit.targetPeriod} (solo ya facturado):
              </span>
              <span className="font-bold tabular-nums text-foreground">
                -{formatCurrency(previewSplit.billedCapital, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Cuotas futuras canceladas:</span>
              <span className="font-bold tabular-nums text-foreground">
                -{formatCurrency(previewSplit.futureCapital, currency)}
              </span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="refund-plan-date"
              className="block text-xs font-semibold text-foreground"
            >
              Fecha de anulación / devolución
            </label>
            <input
              id="refund-plan-date"
              type="date"
              required
              value={refundDate}
              onChange={(e) => setRefundDate(e.target.value)}
              className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <AccountPickerSheet
              label="Cuenta contrapartida (sin caja)"
              placeholder="Seleccionar categoría o cuenta"
              accounts={accounts.filter((a) => !a.isCashOrBank)}
              selectedAccountId={counterpartAccountId}
              onSelect={(acc) => setCounterpartAccountId(acc.id)}
              allowedTypes={[AccountType.EXPENSE, AccountType.INCOME, AccountType.ASSET]}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 px-4 py-2 rounded-lg bg-secondary text-secondary-foreground text-xs font-semibold cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Anulando...' : 'Confirmar devolución'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
