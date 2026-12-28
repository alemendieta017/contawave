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
  formatStatementPeriodLabel,
  resolvePeriodForDate,
} from '@sistema-contable/shared';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_ICON_BADGE,
  CC_INPUT_CLASS,
  CC_MODAL_CARD,
  CC_MODAL_OVERLAY,
  getTodayLocalIso,
} from './credit-card-ui';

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
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo anular la compra en cuotas.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Devolución o anulación de compra en cuotas"
      className={CC_MODAL_OVERLAY}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-lg')}>
        <div className="px-5 py-4 border-b border-border/70 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className={CC_ICON_BADGE}>
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">
                Devolución o anulación de compra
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
              className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="rounded-lg border border-border/70 bg-muted/25 p-3.5 space-y-1.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Monto total a anular:</span>
              <span className="font-bold tabular-nums text-foreground">
                -{formatCurrency(plan.totalCapital, currency)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                Reintegro en {formatStatementPeriodLabel(previewSplit.targetPeriod)} (cuotas ya
                facturadas):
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
              Fecha de devolución o anulación
            </label>
            <input
              id="refund-plan-date"
              type="date"
              required
              value={refundDate}
              onChange={(e) => setRefundDate(e.target.value)}
              className={CC_INPUT_CLASS}
            />
          </div>

          <div className="space-y-1.5">
            <AccountPickerSheet
              label="Categoría o cuenta"
              placeholder="Seleccionar categoría o cuenta"
              accounts={accounts.filter((a) => !a.isCashOrBank)}
              selectedAccountId={counterpartAccountId}
              onSelect={(acc) => setCounterpartAccountId(acc.id)}
              allowedTypes={[AccountType.EXPENSE, AccountType.INCOME, AccountType.ASSET]}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/70">
            <button type="button" onClick={onClose} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className={cn(CC_BTN_PRIMARY, 'px-5')}>
              {submitting ? 'Anulando...' : 'Confirmar devolución'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
