'use client';

import React from 'react';
import { Check, ArrowRight } from 'lucide-react';
import { CurrencySummary, SupportedCurrencyCode } from '@sistema-contable/shared';
import { cn } from '@/lib/utils';

export interface StepBaseCurrencyProps {
  currencies: CurrencySummary[];
  recommendedCode: SupportedCurrencyCode;
  selectedCurrencyId: string;
  onSelectCurrency: (currencyId: string) => void;
  onContinue: () => void;
}

export default function StepBaseCurrency({
  currencies,
  recommendedCode,
  selectedCurrencyId,
  onSelectCurrency,
  onContinue,
}: StepBaseCurrencyProps) {
  return (
    <section
      aria-labelledby="onboarding-step-1-title"
      className="bg-card text-card-foreground rounded-xl border border-border p-4 sm:p-6 shadow-xs space-y-6"
    >
      <div className="space-y-1.5">
        <h1
          id="onboarding-step-1-title"
          className="text-xl sm:text-2xl font-bold tracking-tight text-foreground"
        >
          Elegí tu moneda principal
        </h1>
        <p className="text-sm text-muted-foreground">
          Todos tus reportes, presupuestos y patrimonio neto se calcularán en esta moneda.
        </p>
      </div>

      <div
        role="radiogroup"
        aria-label="Monedas disponibles"
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
      >
        {currencies.map((currency) => {
          const isSelected = currency.id === selectedCurrencyId;
          const isRecommended = currency.code === recommendedCode;

          return (
            <button
              key={currency.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onSelectCurrency(currency.id)}
              className={cn(
                'min-h-11 rounded-xl border p-4 text-left transition flex flex-col justify-between gap-3 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isSelected
                  ? 'border-primary bg-secondary text-secondary-foreground ring-2 ring-ring/30 shadow-brand-glow-sm'
                  : 'border-border bg-card text-card-foreground hover:bg-muted/60',
              )}
            >
              <div className="flex items-start justify-between gap-2 w-full">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={cn(
                      'inline-flex items-center justify-center rounded-lg px-2.5 py-1 text-sm font-bold tracking-tight tabular-nums shrink-0',
                      isSelected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-foreground',
                    )}
                  >
                    {currency.symbol}
                  </span>
                  <span className="text-base font-bold tracking-tight text-foreground">
                    {currency.code}
                  </span>
                </div>

                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-primary text-primary-foreground shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 w-full">
                <span className="text-xs font-medium text-muted-foreground truncate">
                  {currency.name}
                </span>
                {isRecommended && (
                  <span className="inline-flex items-center rounded-full bg-accent text-accent-foreground px-2.5 py-0.5 text-2xs font-semibold shrink-0">
                    Recomendada
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex justify-end pt-2">
        <button
          type="button"
          onClick={onContinue}
          disabled={!selectedCurrencyId}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto min-h-11 px-6 py-2.5 rounded-lg bg-brand-gradient text-white font-semibold text-sm shadow-brand-glow-sm hover:opacity-95 transition disabled:opacity-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>Continuar</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
