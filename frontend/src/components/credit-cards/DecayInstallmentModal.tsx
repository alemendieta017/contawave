'use client';

import React, { useEffect, useState } from 'react';
import { FastForward, X } from 'lucide-react';
import {
  AccountType,
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
} from '@sistema-contable/shared';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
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

export interface DecayInstallmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  plan: CreditCardInstallmentPlanDto | null;
  currency: CurrencyInfo;
  accounts: AccountOption[];
  onSubmit: (
    planId: string,
    payload: { decayDate: string; decayFee: number; feeExpenseAccountId?: string | null },
  ) => Promise<void>;
}

export function DecayInstallmentModal({
  isOpen,
  onClose,
  card,
  plan,
  currency,
  accounts,
  onSubmit,
}: DecayInstallmentModalProps) {
  const [decayDate, setDecayDate] = useState(getTodayLocalIso());
  const [decayFeeRaw, setDecayFeeRaw] = useState('');
  const [feeExpenseAccountId, setFeeExpenseAccountId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !plan) return;
    setDecayDate(getTodayLocalIso());
    setDecayFeeRaw('');
    setFeeExpenseAccountId(plan.interestExpenseAccountId || '');
    setError('');
  }, [isOpen, plan]);

  if (!isOpen || !plan) return null;

  const parseNum = (val: string) => {
    const normalized = card.decimalPlaces === 0 ? val.replace(/[^\d]/g, '') : val.replace(',', '.');
    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const feeAmount = parseNum(decayFeeRaw);
  const displayFee =
    card.decimalPlaces === 0 && decayFeeRaw.replace(/[^\d]/g, '')
      ? new Intl.NumberFormat('es-PY').format(Number(decayFeeRaw.replace(/[^\d]/g, '')))
      : decayFeeRaw;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await onSubmit(plan.id, {
        decayDate,
        decayFee: Math.max(0, feeAmount),
        feeExpenseAccountId: feeExpenseAccountId || null,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo adelantar las cuotas.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Adelantar cuotas"
      className={CC_MODAL_OVERLAY}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-lg')}>
        <div className="px-5 py-4 border-b border-border/70 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className={CC_ICON_BADGE}>
              <FastForward className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-foreground">Adelantar cuotas</h2>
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
              <span className="text-muted-foreground">
                Monto futuro a pasar al extracto actual:
              </span>
              <span className="font-bold tabular-nums text-foreground">
                {formatCurrency(plan.futureCapital, currency)}
              </span>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Las cuotas pendientes se consolidarán en este extracto y se descartarán los intereses
              futuros que aún no se cobraron.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="decay-date" className="block text-xs font-semibold text-foreground">
              Fecha efectiva
            </label>
            <input
              id="decay-date"
              type="date"
              required
              value={decayDate}
              onChange={(e) => setDecayDate(e.target.value)}
              className={CC_INPUT_CLASS}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="decay-fee" className="block text-xs font-semibold text-foreground">
              Comisión o cargo bancario (opcional)
            </label>
            <input
              id="decay-fee"
              type="text"
              inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
              value={displayFee}
              onChange={(e) => setDecayFeeRaw(e.target.value)}
              placeholder="0"
              className={cn(CC_INPUT_CLASS, 'text-right font-bold tabular-nums')}
            />
          </div>

          {feeAmount > 0 && (
            <div className="space-y-1.5">
              <AccountPickerSheet
                label="Categoría de gasto de la comisión (opcional)"
                placeholder="Intereses y Cargos Financieros"
                accounts={accounts}
                selectedAccountId={feeExpenseAccountId}
                onSelect={(acc) => setFeeExpenseAccountId(acc.id)}
                allowedTypes={[AccountType.EXPENSE]}
                prioritizeFinancialExpenses
              />
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-border/70">
            <button type="button" onClick={onClose} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className={cn(CC_BTN_PRIMARY, 'px-5')}>
              {submitting ? 'Aplicando...' : 'Confirmar adelanto'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
