'use client';

import React, { useState } from 'react';
import { ArrowLeft, Check, CreditCard, Plus, Sparkles, Trash2 } from 'lucide-react';
import { CurrencySummary, OnboardingCreditCardInput } from '@sistema-contable/shared';
import { cn } from '@/lib/utils';
import {
  CreditCardOnboardingDraft,
  CreditCardOnboardingForm,
  createEmptyCreditCardOnboardingDraft,
  validateCreditCardOnboardingDraft,
} from '@/components/credit-cards/CreditCardOnboardingForm';
import { createLocalId } from './currency-detection';
import { OnboardingErrorBanner } from './onboarding-ui';

export type OnboardingCreditCardDraft = CreditCardOnboardingDraft & {
  localId: string;
};

export interface StepCreditCardsProps {
  selectedCurrency: CurrencySummary;
  wantsCreditCards: boolean;
  creditCards: OnboardingCreditCardDraft[];
  isSubmitting: boolean;
  submitError: string | null;
  onChangeWantsCreditCards: (wants: boolean) => void;
  onChangeCreditCards: (cards: OnboardingCreditCardDraft[]) => void;
  onBack: () => void;
  onSubmit: (validatedCards: OnboardingCreditCardInput[]) => void;
}

function createEmptyCardDraft(currencyId: string): OnboardingCreditCardDraft {
  return {
    ...createEmptyCreditCardOnboardingDraft(currencyId, createLocalId('cc')),
    localId: createLocalId('cc'),
  };
}

export default function StepCreditCards({
  selectedCurrency,
  wantsCreditCards,
  creditCards,
  isSubmitting,
  submitError,
  onChangeWantsCreditCards,
  onChangeCreditCards,
  onBack,
  onSubmit,
}: StepCreditCardsProps) {
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSelectMode = (wants: boolean) => {
    setValidationError(null);
    onChangeWantsCreditCards(wants);
    if (wants && creditCards.length === 0) {
      onChangeCreditCards([createEmptyCardDraft(selectedCurrency.id)]);
    }
  };

  const handleAddCard = () => {
    setValidationError(null);
    onChangeCreditCards([...creditCards, createEmptyCardDraft(selectedCurrency.id)]);
  };

  const handleRemoveCard = (localId: string) => {
    setValidationError(null);
    onChangeCreditCards(creditCards.filter((card) => card.localId !== localId));
  };

  const handleUpdateCard = (localId: string, patch: Partial<CreditCardOnboardingDraft>) => {
    setValidationError(null);
    onChangeCreditCards(
      creditCards.map((card) => (card.localId === localId ? { ...card, ...patch } : card)),
    );
  };

  const handleSubmitClick = () => {
    if (!wantsCreditCards) {
      setValidationError(null);
      onSubmit([]);
      return;
    }

    if (creditCards.length === 0) {
      setValidationError('Agregá al menos una tarjeta o elegí empezar simple.');
      return;
    }

    const validated: OnboardingCreditCardInput[] = [];

    for (let i = 0; i < creditCards.length; i += 1) {
      const card = creditCards[i];
      const fallbackLabel = `Tarjeta #${i + 1}`;
      const result = validateCreditCardOnboardingDraft(
        card,
        selectedCurrency.decimalPlaces,
        card.name.trim() ? undefined : fallbackLabel,
      );
      if (result.error) {
        setValidationError(result.error);
        return;
      }

      validated.push({
        name: card.name.trim(),
        currencyId: selectedCurrency.id,
        nextClosingDate: card.nextClosingDate,
        nextDueDate: card.nextDueDate,
        creditLimit: result.creditLimit,
        openingBalance: result.totalDebtToday,
        preexistingInstallments: card.preexistingInstallments ?? [],
      });
    }

    setValidationError(null);
    onSubmit(validated);
  };

  const displayError = validationError || submitError;

  return (
    <section
      aria-labelledby="onboarding-step-3-title"
      className="bg-card text-card-foreground rounded-xl border border-border p-4 sm:p-6 shadow-xs space-y-6"
    >
      <div className="space-y-1.5">
        <h1
          id="onboarding-step-3-title"
          className="text-xl sm:text-2xl font-bold tracking-tight text-foreground"
        >
          ¿Querés sumar tus tarjetas de crédito?
        </h1>
        <p className="text-sm text-muted-foreground">
          Copiá los 4 datos de tu banco o empezá simple y agregalas después.
        </p>
      </div>

      {/* Mode Selection */}
      <div
        role="radiogroup"
        aria-label="Configuración de tarjetas de crédito"
        className="space-y-3"
      >
        <button
          type="button"
          role="radio"
          aria-checked={!wantsCreditCards}
          onClick={() => handleSelectMode(false)}
          className={cn(
            'w-full min-h-11 rounded-xl border p-4 text-left transition flex items-center justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            !wantsCreditCards
              ? 'border-ring/60 bg-secondary/70 text-foreground ring-2 ring-ring/20 shadow-brand-glow-sm'
              : 'border-border bg-card text-card-foreground hover:bg-muted/60',
          )}
        >
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-foreground">
              No por ahora, quiero empezar simple (Recomendado)
            </p>
            <p className="text-xs text-muted-foreground">
              Podrás crear y gestionar tarjetas de crédito más adelante desde el menú lateral.
            </p>
          </div>
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex items-center justify-center w-6 h-6 rounded-full border shrink-0',
              !wantsCreditCards ? 'border-ring bg-ring text-white' : 'border-border bg-background',
            )}
          >
            {!wantsCreditCards && <Check className="w-3.5 h-3.5" />}
          </span>
        </button>

        <button
          type="button"
          role="radio"
          aria-checked={wantsCreditCards}
          onClick={() => handleSelectMode(true)}
          className={cn(
            'w-full min-h-11 rounded-xl border p-4 text-left transition flex items-center justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            wantsCreditCards
              ? 'border-ring/60 bg-secondary/70 text-foreground ring-2 ring-ring/20 shadow-brand-glow-sm'
              : 'border-border bg-card text-card-foreground hover:bg-muted/60',
          )}
        >
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-accent text-accent-foreground flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-foreground">Sí, agregar mis tarjetas</p>
              <p className="text-xs text-muted-foreground">
                Línea de crédito, deuda total hoy, próximo cierre y próximo vencimiento en{' '}
                {selectedCurrency.code}.
              </p>
            </div>
          </div>
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex items-center justify-center w-6 h-6 rounded-full border shrink-0',
              wantsCreditCards ? 'border-ring bg-ring text-white' : 'border-border bg-background',
            )}
          >
            {wantsCreditCards && <Check className="w-3.5 h-3.5" />}
          </span>
        </button>
      </div>

      {/* Credit Cards Form List */}
      {wantsCreditCards && (
        <div className="space-y-4">
          {creditCards.map((card, index) => (
            <div
              key={card.localId}
              className="rounded-xl border border-border bg-card-tint/60 p-4 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-foreground">Tarjeta #{index + 1}</h2>
                {creditCards.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Eliminar tarjeta #${index + 1}`}
                    onClick={() => handleRemoveCard(card.localId)}
                    className="inline-flex items-center gap-1 min-h-11 px-3 rounded-lg text-xs font-semibold text-destructive hover:bg-destructive/10 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Eliminar</span>
                  </button>
                )}
              </div>

              <CreditCardOnboardingForm
                draft={card}
                onChange={(patch) => handleUpdateCard(card.localId, patch)}
                selectedCurrency={{
                  code: selectedCurrency.code,
                  symbol: selectedCurrency.symbol,
                  decimalPlaces: selectedCurrency.decimalPlaces,
                }}
                showCurrencySelect={false}
                idPrefix={`card-${card.localId}`}
              />
            </div>
          ))}

          <button
            type="button"
            onClick={handleAddCard}
            className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 text-sm font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-4 h-4" />
            <span>Agregar otra tarjeta</span>
          </button>
        </div>
      )}

      <OnboardingErrorBanner message={displayError} />

      {/* Actions */}
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          disabled={isSubmitting}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 font-semibold text-sm transition disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver</span>
        </button>

        <button
          type="button"
          onClick={handleSubmitClick}
          disabled={isSubmitting}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-6 py-2.5 rounded-lg bg-brand-gradient text-white font-semibold text-sm shadow-brand-glow-sm hover:opacity-95 transition disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Sparkles className="w-4 h-4" />
          <span>{isSubmitting ? 'Configurando...' : 'Finalizar configuración'}</span>
        </button>
      </div>
    </section>
  );
}
