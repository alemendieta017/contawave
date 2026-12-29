'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, Loader2, X } from 'lucide-react';
import { CreditCardDetailResponse, CreditCardListItemDto } from '@sistema-contable/shared';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import { MoneyInput } from '../ui/MoneyInput';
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

export interface RecordCardPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  accounts: AccountOption[];
  onSuccess: (detail: CreditCardDetailResponse) => void;
}

function getDefaultPaymentAmount(card: CreditCardListItemDto): string {
  const nextDueAmt =
    card.nextPaymentDue !== undefined
      ? (card.nextPaymentDue?.amount ?? 0)
      : card.activeStatement.forecastPayable;
  if (nextDueAmt > 0) return String(nextDueAmt);
  if (card.totalDebt > 0) return String(card.totalDebt);
  return '';
}

function getStatementChipLabel(dueInfo: CreditCardListItemDto['nextPaymentDue']): string {
  if (!dueInfo) return 'Total extracto';
  if (dueInfo.paidAmount > 0) return `Restante ${dueInfo.label}`;
  return `Extracto ${dueInfo.label}`;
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
      setAmount(getDefaultPaymentAmount(card));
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
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo registrar el pago.'));
    } finally {
      setSubmitting(false);
    }
  };

  const dueInfo = card.nextPaymentDue;
  const minPayment = dueInfo?.minimumPayment ?? card.activeStatement.minimumPayment;
  const stmtTotal =
    dueInfo !== undefined ? (dueInfo?.amount ?? 0) : card.activeStatement.forecastPayable;
  const stmtChipLabel = getStatementChipLabel(dueInfo);

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cc-payment-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-lg')}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={CC_ICON_BADGE}>
              <Banknote className="w-5 h-5" />
            </div>
            <div>
              <h2 id="cc-payment-title" className="text-lg font-semibold text-foreground">
                Pagar tarjeta
              </h2>
              <p className="text-xs text-muted-foreground">
                {card.name} · Registra un pago desde tu cuenta o efectivo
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

          <AccountPickerSheet
            accounts={accounts}
            selectedAccountId={cashAccountId}
            onSelect={(acc) => setCashAccountId(acc.id)}
            filterMode="CASH_BANK"
            label="Pagar desde"
            placeholder="Seleccionar cuenta..."
            baseCurrency={cardCurrency}
          />

          <div className="space-y-1.5">
            <label htmlFor="cc-pay-amount" className="block text-xs font-semibold text-foreground">
              Monto en {card.currencyCode} ({card.currencySymbol})
            </label>
            <MoneyInput
              id="cc-pay-amount"
              decimalPlaces={card.decimalPlaces}
              required
              value={amount}
              onValueChange={(raw) => setAmount(raw)}
              className={cn(CC_INPUT_CLASS, 'text-base font-bold tracking-tight')}
            />
            <div className="flex flex-wrap gap-2 pt-1">
              {stmtTotal > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(stmtTotal))}
                  className="px-3 py-1.5 rounded-full border border-border bg-card hover:border-indigo-300 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 text-foreground text-xs font-semibold tabular-nums transition cursor-pointer"
                >
                  {stmtChipLabel} ({formatCurrency(stmtTotal, cardCurrency)})
                </button>
              )}
              {minPayment !== null && minPayment > 0 && (
                <button
                  type="button"
                  onClick={() => setAmount(String(minPayment))}
                  className="px-3 py-1.5 rounded-full border border-border bg-card hover:border-indigo-300 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 text-foreground text-xs font-semibold tabular-nums transition cursor-pointer"
                >
                  Mínimo ({formatCurrency(minPayment, cardCurrency)})
                </button>
              )}
              {card.totalDebt > 0 && card.totalDebt !== stmtTotal && (
                <button
                  type="button"
                  onClick={() => setAmount(String(card.totalDebt))}
                  className="px-3 py-1.5 rounded-full border border-border bg-card hover:border-indigo-300 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/40 text-foreground text-xs font-semibold tabular-nums transition cursor-pointer"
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
                className={CC_INPUT_CLASS}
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
                className={CC_INPUT_CLASS}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border/70">
            <button type="button" onClick={onClose} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className={cn(CC_BTN_PRIMARY, 'px-5')}>
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Registrar pago</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
