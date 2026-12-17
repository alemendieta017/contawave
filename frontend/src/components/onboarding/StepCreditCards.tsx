'use client';

import React, { useState } from 'react';
import { ArrowLeft, Check, CreditCard, Plus, Sparkles, Trash2 } from 'lucide-react';
import { CurrencySummary, OnboardingCreditCardInput } from '@sistema-contable/shared';
import { cn } from '@/lib/utils';
import { parseAmountInput } from './currency-detection';

export interface OnboardingCreditCardDraft {
  localId: string;
  name: string;
  defaultClosingDay: string;
  defaultDueDay: string;
  creditLimit: string;
  openingBalance: string;
}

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

function createEmptyCardDraft(): OnboardingCreditCardDraft {
  return {
    localId: `cc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    defaultClosingDay: '',
    defaultDueDay: '',
    creditLimit: '',
    openingBalance: '',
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
  const inputMode = selectedCurrency.decimalPlaces === 0 ? 'numeric' : 'decimal';

  const handleSelectMode = (wants: boolean) => {
    setValidationError(null);
    onChangeWantsCreditCards(wants);
    if (wants && creditCards.length === 0) {
      onChangeCreditCards([createEmptyCardDraft()]);
    }
  };

  const handleAddCard = () => {
    setValidationError(null);
    onChangeCreditCards([...creditCards, createEmptyCardDraft()]);
  };

  const handleRemoveCard = (localId: string) => {
    setValidationError(null);
    const next = creditCards.filter((card) => card.localId !== localId);
    onChangeCreditCards(next);
  };

  const handleUpdateCard = (
    localId: string,
    field: keyof Omit<OnboardingCreditCardDraft, 'localId'>,
    value: string,
  ) => {
    setValidationError(null);
    onChangeCreditCards(
      creditCards.map((card) => (card.localId === localId ? { ...card, [field]: value } : card)),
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
      const label = card.name.trim() || `Tarjeta #${i + 1}`;

      if (!card.name.trim()) {
        setValidationError(`Ingresá el nombre de la tarjeta #${i + 1}.`);
        return;
      }

      const closingDay = Number(card.defaultClosingDay);
      if (
        !card.defaultClosingDay.trim() ||
        !Number.isInteger(closingDay) ||
        closingDay < 1 ||
        closingDay > 31
      ) {
        setValidationError(`El día de cierre de "${label}" debe estar entre 1 y 31.`);
        return;
      }

      const dueDay = Number(card.defaultDueDay);
      if (!card.defaultDueDay.trim() || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) {
        setValidationError(`El día de vencimiento de "${label}" debe estar entre 1 y 31.`);
        return;
      }

      let parsedLimit: number | null = null;
      if (card.creditLimit.trim() !== '') {
        const limitVal = parseAmountInput(card.creditLimit);
        if (Number.isNaN(limitVal) || limitVal <= 0) {
          setValidationError(`El límite de crédito de "${label}" debe ser mayor a 0.`);
          return;
        }
        parsedLimit = limitVal;
      }

      let parsedOpeningBalance = 0;
      if (card.openingBalance.trim() !== '') {
        const balanceVal = parseAmountInput(card.openingBalance);
        if (Number.isNaN(balanceVal) || balanceVal < 0) {
          setValidationError(`El saldo actual de "${label}" no puede ser negativo.`);
          return;
        }
        parsedOpeningBalance = balanceVal;
      }

      validated.push({
        name: card.name.trim(),
        currencyId: selectedCurrency.id,
        defaultClosingDay: closingDay,
        defaultDueDay: dueDay,
        creditLimit: parsedLimit,
        openingBalance: parsedOpeningBalance,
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
          Podés empezar simple ahora y agregarlas cuando quieras, o registrarlas desde hoy para
          reflejar su deuda en tu patrimonio neto.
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
              ? 'border-primary bg-secondary text-secondary-foreground ring-2 ring-ring/30 shadow-brand-glow-sm'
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
              !wantsCreditCards
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background',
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
              ? 'border-primary bg-secondary text-secondary-foreground ring-2 ring-ring/30 shadow-brand-glow-sm'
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
                Configurá nombre, cierre, vencimiento y saldo actual en {selectedCurrency.code}.
              </p>
            </div>
          </div>
          <span
            aria-hidden="true"
            className={cn(
              'inline-flex items-center justify-center w-6 h-6 rounded-full border shrink-0',
              wantsCreditCards
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background',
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <label
                    htmlFor={`card-name-${card.localId}`}
                    className="block text-xs font-semibold text-foreground"
                  >
                    Nombre de la tarjeta
                  </label>
                  <input
                    id={`card-name-${card.localId}`}
                    type="text"
                    value={card.name}
                    onChange={(e) => handleUpdateCard(card.localId, 'name', e.target.value)}
                    placeholder="Ej. Visa Santander"
                    className="w-full min-h-11 rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`card-closing-${card.localId}`}
                    className="block text-xs font-semibold text-foreground"
                  >
                    Día de cierre (1-31)
                  </label>
                  <input
                    id={`card-closing-${card.localId}`}
                    type="number"
                    min={1}
                    max={31}
                    inputMode="numeric"
                    value={card.defaultClosingDay}
                    onChange={(e) =>
                      handleUpdateCard(card.localId, 'defaultClosingDay', e.target.value)
                    }
                    placeholder="20"
                    className="w-full min-h-11 rounded-lg border border-input bg-background px-3 py-2 text-right text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`card-due-${card.localId}`}
                    className="block text-xs font-semibold text-foreground"
                  >
                    Día de vencimiento (1-31)
                  </label>
                  <input
                    id={`card-due-${card.localId}`}
                    type="number"
                    min={1}
                    max={31}
                    inputMode="numeric"
                    value={card.defaultDueDay}
                    onChange={(e) =>
                      handleUpdateCard(card.localId, 'defaultDueDay', e.target.value)
                    }
                    placeholder="5"
                    className="w-full min-h-11 rounded-lg border border-input bg-background px-3 py-2 text-right text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`card-limit-${card.localId}`}
                    className="block text-xs font-semibold text-foreground"
                  >
                    Límite de crédito (opcional)
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-xs font-semibold text-muted-foreground pointer-events-none">
                      {selectedCurrency.symbol}
                    </span>
                    <input
                      id={`card-limit-${card.localId}`}
                      type="text"
                      inputMode={inputMode}
                      value={card.creditLimit}
                      onChange={(e) =>
                        handleUpdateCard(card.localId, 'creditLimit', e.target.value)
                      }
                      placeholder="Sin límite"
                      className="w-full min-h-11 rounded-lg border border-input bg-background pl-10 pr-3 py-2 text-right text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={`card-balance-${card.localId}`}
                    className="block text-xs font-semibold text-foreground"
                  >
                    Saldo actual (opcional)
                  </label>
                  <div className="relative flex items-center">
                    <span className="absolute left-3 text-xs font-semibold text-muted-foreground pointer-events-none">
                      {selectedCurrency.symbol}
                    </span>
                    <input
                      id={`card-balance-${card.localId}`}
                      type="text"
                      inputMode={inputMode}
                      value={card.openingBalance}
                      onChange={(e) =>
                        handleUpdateCard(card.localId, 'openingBalance', e.target.value)
                      }
                      placeholder="0"
                      className="w-full min-h-11 rounded-lg border border-input bg-background pl-10 pr-3 py-2 text-right text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                </div>
              </div>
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

      {displayError && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          {displayError}
        </div>
      )}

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
