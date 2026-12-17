'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, RotateCcw, X } from 'lucide-react';
import { CreditCardDetailResponse, CreditCardListItemDto } from '@sistema-contable/shared';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import { cn, formatInputDisplay, parseInputRaw, type CurrencyInfo } from '../../lib/utils';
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

export interface RecordCardRefundModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  accounts: AccountOption[];
  onSuccess: (detail: CreditCardDetailResponse) => void;
}

export function RecordCardRefundModal({
  isOpen,
  onClose,
  card,
  accounts,
  onSuccess,
}: RecordCardRefundModalProps) {
  const [counterpartAccountId, setCounterpartAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [refundedAt, setRefundedAt] = useState(getTodayLocalIso());
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const cardCurrency: CurrencyInfo = {
    code: card.currencyCode,
    symbol: card.currencySymbol,
    decimalPlaces: card.decimalPlaces,
  };

  useEffect(() => {
    if (isOpen) {
      setCounterpartAccountId('');
      setAmount('');
      setRefundedAt(getTodayLocalIso());
      setDescription('');
      setError('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const numAmt = Number(amount || 0);
    if (!counterpartAccountId) {
      setError('Selecciona una categoría de gasto o ingreso.');
      return;
    }
    if (!numAmt || numAmt <= 0) {
      setError('El monto del reintegro debe ser mayor a 0.');
      return;
    }
    if (!description.trim()) {
      setError('Ingresa un concepto.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await api.creditCards.recordRefund(card.id, {
        counterpartAccountId,
        amount: numAmt,
        refundedAt,
        description: description.trim(),
      });
      onSuccess(updated);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo registrar el reintegro.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cc-refund-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-lg')}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={CC_ICON_BADGE}>
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h2 id="cc-refund-title" className="text-lg font-semibold text-foreground">
                Registrar reintegro
              </h2>
              <p className="text-xs text-muted-foreground">
                Descuenta promociones, devoluciones o créditos del extracto.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <div className="rounded-lg border border-indigo-200/70 dark:border-indigo-900/50 bg-indigo-50/50 dark:bg-indigo-950/30 p-3 text-xs text-muted-foreground">
            Se registrará como reintegro en tu extracto sin descontar dinero de tus cuentas
            bancarias.
          </div>

          <AccountPickerSheet
            accounts={accounts}
            selectedAccountId={counterpartAccountId}
            onSelect={(acc) => setCounterpartAccountId(acc.id)}
            allowedTypes={['EXPENSE', 'INCOME']}
            label="Categoría afectada"
            placeholder="Seleccionar categoría de gasto o ingreso..."
            baseCurrency={cardCurrency}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="cc-ref-amount"
                className="block text-xs font-semibold text-foreground"
              >
                Monto ({card.currencySymbol})
              </label>
              <input
                id="cc-ref-amount"
                type="text"
                inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
                required
                value={formatInputDisplay(amount)}
                onChange={(e) => setAmount(parseInputRaw(e.target.value))}
                className={cn(CC_INPUT_CLASS, 'font-bold tabular-nums')}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cc-ref-date" className="block text-xs font-semibold text-foreground">
                Fecha
              </label>
              <input
                id="cc-ref-date"
                type="date"
                required
                value={refundedAt}
                onChange={(e) => setRefundedAt(e.target.value)}
                className={CC_INPUT_CLASS}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cc-ref-desc" className="block text-xs font-semibold text-foreground">
              Concepto
            </label>
            <input
              id="cc-ref-desc"
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej. Reintegro 20% Supermercado, devolución parcial..."
              className={CC_INPUT_CLASS}
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border/70">
            <button type="button" onClick={onClose} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className={cn(CC_BTN_PRIMARY, 'px-5')}>
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Registrar reintegro</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
