'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, Loader2, X } from 'lucide-react';
import { CreditCardDetailResponse, CreditCardListItemDto } from '@sistema-contable/shared';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import {
  formatCurrency,
  formatInputDisplay,
  parseInputRaw,
  type CurrencyInfo,
} from '../../lib/utils';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { getTodayLocalIso } from './credit-card-ui';

export interface RecordCardPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  accounts: AccountOption[];
  onSuccess: (detail: CreditCardDetailResponse) => void;
}

export function RecordCardPaymentModal({
  isOpen,
  onClose,
  card,
  accounts,
  onSuccess,
}: RecordCardPaymentModalProps) {
  const liquidAccounts = useMemo(
    () =>
      accounts.filter(
        (a) => a.status !== 'INACTIVE' && Boolean(a.isCashOrBank) && !a.isControlAccount,
      ),
    [accounts],
  );

  const [cashAccountId, setCashAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [paidAt, setPaidAt] = useState(getTodayLocalIso());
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
      const sameCurrencyBank = liquidAccounts.find((a) => a.currencyCode === card.currencyCode);
      setCashAccountId((sameCurrencyBank || liquidAccounts[0])?.id || '');
      const defaultAmt =
        card.activeStatement.forecastPayable > 0
          ? String(card.activeStatement.forecastPayable)
          : card.totalDebt > 0
            ? String(card.totalDebt)
            : '';
      setAmount(defaultAmt);
      setPaidAt(getTodayLocalIso());
      setDescription(`Pago ${card.name}`);
      setError('');
    }
  }, [isOpen, card, liquidAccounts]);

  if (!isOpen) return null;

  const selectedCashAccount = liquidAccounts.find((a) => a.id === cashAccountId);
  const numericAmount = Number(amount || 0);
  const cashRate =
    selectedCashAccount?.rateToBase && selectedCashAccount.rateToBase > 0
      ? selectedCashAccount.rateToBase
      : 1;
  const isCrossCurrency =
    selectedCashAccount &&
    selectedCashAccount.currencyCode &&
    selectedCashAccount.currencyCode !== card.currencyCode &&
    numericAmount > 0;
  const bankEquivalent = isCrossCurrency
    ? (numericAmount * card.rateToBase) / cashRate
    : numericAmount;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!cashAccountId) {
      setError('Selecciona una cuenta bancaria o efectivo.');
      return;
    }
    if (!numericAmount || numericAmount <= 0) {
      setError('El monto del pago debe ser mayor a 0.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await api.creditCards.recordPayment(card.id, {
        cashAccountId,
        amount: numericAmount,
        paidAt,
        description: description.trim() || undefined,
      });
      onSuccess(updated);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo registrar el pago.');
    } finally {
      setSubmitting(false);
    }
  };

  const minPayment = card.activeStatement.minimumPayment;
  const stmtTotal = card.activeStatement.forecastPayable;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cc-payment-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-card text-card-foreground border border-border rounded-t-2xl sm:rounded-xl w-full max-w-lg max-h-full flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-secondary text-primary flex items-center justify-center">
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h2 id="cc-payment-title" className="text-lg font-semibold text-foreground">
                Pagar tarjeta
              </h2>
              <p className="text-xs text-muted-foreground">
                {card.name} · Movimiento real desde Caja o Banco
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

          <AccountPickerSheet
            accounts={accounts}
            selectedAccountId={cashAccountId}
            onSelect={(acc) => setCashAccountId(acc.id)}
            filterMode="CASH_BANK"
            label="Pagar desde (Caja o Banco)"
            placeholder="Seleccionar cuenta líquida..."
            baseCurrency={cardCurrency}
          />

          <div className="space-y-1.5">
            <label htmlFor="cc-pay-amount" className="block text-xs font-semibold text-foreground">
              Monto en {card.currencyCode} ({card.currencySymbol})
            </label>
            <input
              id="cc-pay-amount"
              type="text"
              inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
              required
              value={formatInputDisplay(amount)}
              onChange={(e) => setAmount(parseInputRaw(e.target.value))}
              className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-base font-bold tracking-tight tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="flex flex-wrap gap-2 pt-1">
              {stmtTotal > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(stmtTotal))}
                  className="px-2.5 py-1 rounded-full bg-secondary text-secondary-foreground text-xs font-semibold tabular-nums cursor-pointer"
                >
                  Total extracto ({formatCurrency(stmtTotal, cardCurrency)})
                </button>
              )}
              {minPayment !== null && minPayment > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(minPayment))}
                  className="px-2.5 py-1 rounded-full bg-secondary text-secondary-foreground text-xs font-semibold tabular-nums cursor-pointer"
                >
                  Mínimo ({formatCurrency(minPayment, cardCurrency)})
                </button>
              )}
              {card.totalDebt > 0 && card.totalDebt !== stmtTotal && (
                <button
                  type="button"
                  onClick={() => setAmount(String(card.totalDebt))}
                  className="px-2.5 py-1 rounded-full bg-secondary text-secondary-foreground text-xs font-semibold tabular-nums cursor-pointer"
                >
                  Deuda total ({formatCurrency(card.totalDebt, cardCurrency)})
                </button>
              )}
            </div>
            {isCrossCurrency && selectedCashAccount && (
              <p className="text-xs text-muted-foreground tabular-nums">
                Se debitará{' '}
                <strong className="text-foreground">
                  {formatCurrency(bankEquivalent, {
                    code: selectedCashAccount.currencyCode,
                    symbol: selectedCashAccount.currencySymbol,
                    decimalPlaces: selectedCashAccount.decimalPlaces,
                  })}
                </strong>{' '}
                de {selectedCashAccount.name} según tipo de cambio.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="cc-pay-date" className="block text-xs font-semibold text-foreground">
                Fecha de pago
              </label>
              <input
                id="cc-pay-date"
                type="date"
                required
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="cc-pay-desc" className="block text-xs font-semibold text-foreground">
                Concepto (opcional)
              </label>
              <input
                id="cc-pay-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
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
              className="inline-flex items-center gap-2 min-h-11 px-5 py-2 rounded-lg bg-brand-gradient text-white text-xs font-semibold shadow-brand-glow-sm disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Registrar pago</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
