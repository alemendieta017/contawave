'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, RotateCcw, X } from 'lucide-react';
import { CreditCardDetailResponse, CreditCardListItemDto } from '@sistema-contable/shared';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import { formatInputDisplay, parseInputRaw, type CurrencyInfo } from '../../lib/utils';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { getTodayLocalIso } from './credit-card-ui';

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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cc-refund-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-card text-card-foreground border border-border rounded-t-2xl sm:rounded-xl w-full max-w-lg max-h-full flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-secondary text-primary flex items-center justify-center">
              <RotateCcw className="w-5 h-5" />
            </div>
            <div>
              <h2 id="cc-refund-title" className="text-lg font-semibold text-foreground">
                Reintegro / devolución
              </h2>
              <p className="text-xs text-muted-foreground">
                Descuenta consumos del extracto sin mover Caja ni Banco.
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
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs font-medium text-destructive"
            >
              {error}
            </div>
          )}

          <div className="rounded-lg border border-border bg-secondary/40 p-3 text-xs text-muted-foreground">
            Este movimiento aparecerá en{' '}
            <strong className="text-foreground">Reintegros y devoluciones</strong> y no se mezclará
            con tus pagos realizados desde banco.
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
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm font-bold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
              className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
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
              className="inline-flex items-center gap-2 min-h-11 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Registrar reintegro</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
