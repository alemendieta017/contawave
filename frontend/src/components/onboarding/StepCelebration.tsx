'use client';

import React from 'react';
import { ArrowRight, CheckCircle2, CreditCard, PlusCircle, Wallet } from 'lucide-react';
import { CompleteOnboardingResponse, CurrencySummary } from '@sistema-contable/shared';
import { KpiCard } from '@/components/ui/KpiCard';
import { APP_ROUTES } from '@/lib/routes';
import { formatCurrency } from '@/lib/utils';

export interface StepCelebrationProps {
  result: CompleteOnboardingResponse;
  selectedCurrency: CurrencySummary;
  onNavigate: (path: typeof APP_ROUTES.NEW_TRANSACTION | typeof APP_ROUTES.TRANSACTIONS) => void;
}

export default function StepCelebration({
  result,
  selectedCurrency,
  onNavigate,
}: StepCelebrationProps) {
  return (
    <section
      aria-labelledby="onboarding-step-4-title"
      className="bg-card text-card-foreground rounded-xl border border-border p-4 sm:p-6 shadow-xs space-y-6"
    >
      <div className="text-center space-y-3">
        <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-brand-teal/15 text-brand-teal mx-auto">
          <CheckCircle2 className="w-8 h-8" />
        </div>
        <div className="space-y-1">
          <h1
            id="onboarding-step-4-title"
            className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground"
          >
            ¡Tu espacio financiero está listo!
          </h1>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Configuramos tu moneda principal, tus cuentas iniciales, categorías y períodos del año
            con partida doble automática.
          </p>
        </div>
      </div>

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard
          variant="emerald"
          label="Activos Iniciales"
          value={formatCurrency(result.initialAssets, selectedCurrency)}
        />
        <KpiCard
          variant="rose"
          label="Pasivos Iniciales"
          value={formatCurrency(result.initialLiabilities, selectedCurrency)}
        />
        <KpiCard
          variant="hero"
          label="Patrimonio Neto Inicial"
          value={formatCurrency(result.initialNetWorth, selectedCurrency)}
        />
      </div>

      {/* Accounts & Credit Cards Created Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-border bg-card-tint/60 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-foreground">Cuentas creadas</span>
          </div>
          <span className="text-lg font-bold tracking-tight tabular-nums text-foreground">
            {result.accountsCreated}
          </span>
        </div>

        <div className="rounded-xl border border-border bg-card-tint/60 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-secondary text-secondary-foreground flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <span className="text-sm font-medium text-foreground">Tarjetas creadas</span>
          </div>
          <span className="text-lg font-bold tracking-tight tabular-nums text-foreground">
            {result.creditCardsCreated}
          </span>
        </div>
      </div>

      {/* Primary & Secondary CTAs */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
        <button
          type="button"
          onClick={() => onNavigate(APP_ROUTES.NEW_TRANSACTION)}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-6 py-2.5 rounded-lg bg-brand-gradient text-white font-semibold text-sm shadow-brand-glow-sm hover:opacity-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <PlusCircle className="w-4 h-4" />
          <span>Registrar mi primer gasto</span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate(APP_ROUTES.TRANSACTIONS)}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-6 py-2.5 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 font-semibold text-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span>Ir a mis Movimientos</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
}
