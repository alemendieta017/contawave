'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { CreditCard, Loader2, X } from 'lucide-react';
import { CreateCreditCardRequest, CreditCardDetailResponse } from '@sistema-contable/shared';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import { cn, type CurrencyInfo } from '../../lib/utils';
import {
  CreditCardOnboardingDraft,
  CreditCardOnboardingForm,
  createEmptyCreditCardOnboardingDraft,
  validateCreditCardOnboardingDraft,
} from './CreditCardOnboardingForm';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_ICON_BADGE,
  CC_MODAL_CARD,
  CC_MODAL_OVERLAY,
  getCreditCardErrorMessage,
} from './credit-card-ui';

export interface CurrencyItem {
  id: string;
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
  rateToBase: number;
  isBase?: boolean;
}

export interface NewCreditCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (detail: CreditCardDetailResponse) => void;
  accounts: AccountOption[];
  currencies: CurrencyItem[];
}

export function NewCreditCardModal({
  isOpen,
  onClose,
  onCreated,
  currencies,
}: NewCreditCardModalProps) {
  const defaultCurrency = useMemo(
    () => currencies.find((c) => c.isBase) || currencies[0],
    [currencies],
  );

  const [draft, setDraft] = useState<CreditCardOnboardingDraft>(() =>
    createEmptyCreditCardOnboardingDraft(defaultCurrency?.id || ''),
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setDraft(createEmptyCreditCardOnboardingDraft(defaultCurrency?.id || ''));
      setError('');
    }
  }, [isOpen, defaultCurrency]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  const selectedCurrency = useMemo(
    () => currencies.find((c) => c.id === draft.currencyId) || defaultCurrency,
    [currencies, draft.currencyId, defaultCurrency],
  );

  const currencyInfo: CurrencyInfo = useMemo(
    () =>
      selectedCurrency
        ? {
            code: selectedCurrency.code,
            symbol: selectedCurrency.symbol,
            decimalPlaces: selectedCurrency.decimalPlaces,
          }
        : { code: 'PYG', symbol: '₲', decimalPlaces: 0 },
    [selectedCurrency],
  );

  if (!isOpen) return null;

  const decimals = currencyInfo.decimalPlaces ?? 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const validation = validateCreditCardOnboardingDraft(draft, decimals);
    if (validation.error) {
      setError(validation.error);
      return;
    }

    const payload: CreateCreditCardRequest = {
      name: draft.name.trim(),
      currencyId: selectedCurrency?.id,
      nextClosingDate: draft.nextClosingDate,
      nextDueDate: draft.nextDueDate,
      creditLimit: validation.creditLimit,
      openingMode:
        validation.totalDebtToday > 0 || (draft.preexistingInstallments?.length ?? 0) > 0
          ? 'EXISTING'
          : 'NEW',
      openingBalance: validation.totalDebtToday,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      counterpartAccountId: null,
      preexistingInstallments: draft.preexistingInstallments ?? [],
    };

    setSubmitting(true);
    try {
      const created = await api.creditCards.create(payload);
      onCreated(created);
      onClose();
    } catch (err: unknown) {
      setError(getCreditCardErrorMessage(err, 'No se pudo crear la tarjeta de crédito.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={CC_MODAL_OVERLAY}
      role="dialog"
      aria-modal="true"
      aria-labelledby="new-credit-card-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={cn(CC_MODAL_CARD, 'max-w-xl')}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-border/70 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={CC_ICON_BADGE}>
              <CreditCard className="w-5 h-5" />
            </div>
            <div>
              <h2 id="new-credit-card-title" className="text-lg font-semibold text-foreground">
                Nueva tarjeta de crédito
              </h2>
              <p className="text-xs text-muted-foreground">
                Copiá los 4 datos principales desde la app de tu banco.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-11 min-w-11 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-5">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          <CreditCardOnboardingForm
            draft={draft}
            onChange={(patch) => setDraft((prev) => ({ ...prev, ...patch }))}
            selectedCurrency={currencyInfo}
            showCurrencySelect
            currencies={currencies}
            idPrefix="cc"
          />

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border/70">
            <button type="button" onClick={onClose} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>
            <button type="submit" disabled={submitting} className={cn(CC_BTN_PRIMARY, 'px-5')}>
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{submitting ? 'Creando...' : 'Crear tarjeta'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
