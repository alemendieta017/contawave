'use client';

import React, { useEffect, useState } from 'react';
import { CalendarPlus, Loader2, X } from 'lucide-react';
import {
  addMonthsToPeriod,
  CreditCardDetailResponse,
  CreditCardListItemDto,
  formatStatementPeriodLabel,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { api } from '../../services/api';
import {
  cn,
  formatCurrency,
  formatInputDisplay,
  parseInputRaw,
  type CurrencyInfo,
} from '../../lib/utils';
import { getTodayLocalIso } from './credit-card-ui';

export interface PreexistingInstallmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  card: CreditCardListItemDto;
  onSuccess: (detail: CreditCardDetailResponse) => void;
}

export function PreexistingInstallmentModal({
  isOpen,
  onClose,
  card,
  onSuccess,
}: PreexistingInstallmentModalProps) {
  const [description, setDescription] = useState('');
  const [startInstallmentNumber, setStartInstallmentNumber] = useState('1');
  const [installmentsCount, setInstallmentsCount] = useState('6');
  const [principalPerInstallment, setPrincipalPerInstallment] = useState('');
  const [firstStatementPeriod, setFirstStatementPeriod] = useState('');
  const [withInterest, setWithInterest] = useState(false);
  const [interestPerInstallment, setInterestPerInstallment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const cardCurrency: CurrencyInfo = {
    code: card.currencyCode,
    symbol: card.currencySymbol,
    decimalPlaces: card.decimalPlaces,
  };

  const periodOptions = [0, 1, 2, 3].map((offset) => {
    const p = addMonthsToPeriod(card.activePeriod, offset);
    return { period: p, label: formatStatementPeriodLabel(p) };
  });

  useEffect(() => {
    if (isOpen) {
      setDescription('');
      setStartInstallmentNumber('2');
      setInstallmentsCount('6');
      setPrincipalPerInstallment('');
      setFirstStatementPeriod(addMonthsToPeriod(card.activePeriod, 1));
      setWithInterest(false);
      setInterestPerInstallment('');
      setError('');
    }
  }, [isOpen, card.activePeriod]);

  if (!isOpen) return null;

  const startNum = Math.max(1, Math.floor(Number(startInstallmentNumber) || 1));
  const totalNum = Math.max(2, Math.floor(Number(installmentsCount) || 2));
  const remainingCount = Math.max(0, totalNum - startNum + 1);
  const principalUnit = roundCreditCardMoney(
    Number(principalPerInstallment || 0),
    card.decimalPlaces,
  );
  const totalRemainingCapital = roundCreditCardMoney(
    remainingCount * principalUnit,
    card.decimalPlaces,
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!description.trim()) {
      setError('La descripción es obligatoria.');
      return;
    }
    if (startNum > totalNum || totalNum < 2) {
      setError('Verifica la cuota próxima y el total de cuotas (mínimo 2).');
      return;
    }
    if (principalUnit <= 0) {
      setError('El capital por cuota debe ser mayor a 0.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await api.creditCards.createInstallmentPlan(card.id, {
        description: description.trim(),
        purchaseDate: getTodayLocalIso(),
        categoryAccountId: null,
        totalCapital: totalRemainingCapital,
        startInstallmentNumber: startNum,
        installmentsCount: totalNum,
        firstStatementPeriod: firstStatementPeriod || addMonthsToPeriod(card.activePeriod, 1),
        withInterest,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: withInterest
          ? roundCreditCardMoney(Number(interestPerInstallment || 0), card.decimalPlaces)
          : 0,
        isPreexisting: true,
      });
      onSuccess(updated);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'No se pudo agregar el plan preexistente.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cc-preexisting-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-card text-card-foreground border border-border rounded-t-2xl sm:rounded-xl w-full max-w-lg max-h-full flex flex-col overflow-hidden shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-secondary text-primary flex items-center justify-center">
              <CalendarPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 id="cc-preexisting-title" className="text-lg font-semibold text-foreground">
                Cuotas preexistentes
              </h2>
              <p className="text-xs text-muted-foreground">
                Agrega una compra en cuotas previa contra Capital (sin afectar gastos del mes).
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

          <div className="space-y-1.5">
            <label htmlFor="pre-inst-desc" className="block text-xs font-semibold text-foreground">
              Descripción de la compra
            </label>
            <input
              id="pre-inst-desc"
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej. Notebook, Heladera..."
              className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="pre-inst-start"
                className="block text-xs font-semibold text-foreground"
              >
                Próxima cuota (k)
              </label>
              <input
                id="pre-inst-start"
                type="number"
                min={1}
                value={startInstallmentNumber}
                onChange={(e) => setStartInstallmentNumber(e.target.value)}
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pre-inst-total"
                className="block text-xs font-semibold text-foreground"
              >
                Total cuotas (N)
              </label>
              <input
                id="pre-inst-total"
                type="number"
                min={2}
                value={installmentsCount}
                onChange={(e) => setInstallmentsCount(e.target.value)}
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label
                htmlFor="pre-inst-principal"
                className="block text-xs font-semibold text-foreground"
              >
                Capital por cuota ({card.currencySymbol})
              </label>
              <input
                id="pre-inst-principal"
                type="text"
                inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
                required
                value={formatInputDisplay(principalPerInstallment)}
                onChange={(e) => setPrincipalPerInstallment(parseInputRaw(e.target.value))}
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pre-inst-period"
                className="block text-xs font-semibold text-foreground"
              >
                Extracto próxima cuota
              </label>
              <select
                id="pre-inst-period"
                value={firstStatementPeriod}
                onChange={(e) => setFirstStatementPeriod(e.target.value)}
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {periodOptions.map((opt) => (
                  <option key={opt.period} value={opt.period}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-foreground">¿Tiene interés?</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setWithInterest(false)}
                className={cn(
                  'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border cursor-pointer',
                  !withInterest
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground border-border',
                )}
              >
                Sin interés (0%)
              </button>
              <button
                type="button"
                onClick={() => setWithInterest(true)}
                className={cn(
                  'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border cursor-pointer',
                  withInterest
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-background text-muted-foreground border-border',
                )}
              >
                Con interés
              </button>
            </div>
          </div>

          {withInterest && (
            <div className="space-y-1.5">
              <label htmlFor="pre-inst-int" className="block text-xs font-semibold text-foreground">
                Interés por cuota ({card.currencySymbol})
              </label>
              <input
                id="pre-inst-int"
                type="text"
                inputMode={card.decimalPlaces === 0 ? 'numeric' : 'decimal'}
                value={formatInputDisplay(interestPerInstallment)}
                onChange={(e) => setInterestPerInstallment(parseInputRaw(e.target.value))}
                className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-sm font-semibold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          )}

          <div className="rounded-lg bg-muted/40 border border-border p-3 text-xs space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">
                Capital vivo a registrar ({remainingCount} cuotas restantes):
              </span>
              <strong className="text-foreground font-bold tracking-tight tabular-nums">
                {formatCurrency(totalRemainingCapital, cardCurrency)}
              </strong>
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
              className="inline-flex items-center gap-2 min-h-11 px-5 py-2 rounded-lg bg-primary text-primary-foreground text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>Agregar cuotas</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
