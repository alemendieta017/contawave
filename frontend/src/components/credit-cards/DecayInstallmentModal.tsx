'use client';

import React, { useEffect, useState } from 'react';
import { FastForward, X } from 'lucide-react';
import {
  AccountType,
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
} from '@sistema-contable/shared';
import { formatCurrency, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { getTodayLocalIso } from './credit-card-ui';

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
      setError(err?.message || 'No se pudo ejecutar el decaimiento de cuotas.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Decaimiento de cuotas"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
    >
      <div className="bg-card text-card-foreground border border-border rounded-t-2xl sm:rounded-xl w-full max-w-lg max-h-full flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <FastForward className="w-5 h-5 text-primary" />
            <div>
              <h2 className="text-base font-bold text-foreground">Decaimiento de cuotas</h2>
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
              <span className="text-muted-foreground">Capital futuro a acelerar al extracto:</span>
              <span className="font-bold tabular-nums text-foreground">
                {formatCurrency(plan.futureCapital, currency)}
              </span>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              Las cuotas futuras pasarán a estado <strong>Acelerada</strong> y sus intereses no
              devengados quedarán descartados. No se duplica el pasivo en Balance General.
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="decay-date" className="block text-xs font-semibold text-foreground">
              Fecha efectiva de decaimiento
            </label>
            <input
              id="decay-date"
              type="date"
              required
              value={decayDate}
              onChange={(e) => setDecayDate(e.target.value)}
              className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="decay-fee" className="block text-xs font-semibold text-foreground">
              Comisión o cargo por decaimiento (opcional)
            </label>
            <input
              id="decay-fee"
              type="text"
              inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
              value={displayFee}
              onChange={(e) => setDecayFeeRaw(e.target.value)}
              placeholder="0"
              className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-right font-bold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          {feeAmount > 0 && (
            <div className="space-y-1.5">
              <AccountPickerSheet
                label="Categoría de gasto de la comisión (opcional)"
                placeholder="Default: Intereses y Cargos Financieros"
                accounts={accounts}
                selectedAccountId={feeExpenseAccountId}
                onSelect={(acc) => setFeeExpenseAccountId(acc.id)}
                allowedTypes={[AccountType.EXPENSE]}
                prioritizeFinancialExpenses
              />
            </div>
          )}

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
              {submitting ? 'Aplicando...' : 'Acelerar cuotas'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
