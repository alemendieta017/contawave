'use client';

import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import BrandLogo from '@/components/brand/BrandLogo';
import { cn } from '@/lib/utils';
import { OnboardingWizardStep, useOnboardingWizard } from '@/hooks/useOnboardingWizard';
import StepBaseCurrency from './StepBaseCurrency';
import StepMoneyAccounts from './StepMoneyAccounts';
import StepCreditCards from './StepCreditCards';
import StepCelebration from './StepCelebration';

const STEP_LABELS: Record<OnboardingWizardStep, string> = {
  1: 'Moneda',
  2: 'Cuentas',
  3: 'Tarjetas',
  4: 'Listo',
};

export default function OnboardingWizard() {
  const {
    step,
    setStep,
    currencies,
    recommendedCode,
    selectedCurrency,
    loadingCurrencies,
    loadError,
    loadCurrencies,
    accounts,
    setAccounts,
    wantsCreditCards,
    setWantsCreditCards,
    creditCards,
    setCreditCards,
    isSubmitting,
    submitError,
    setSubmitError,
    completedResult,
    handleSelectCurrency,
    handleSkipZero,
    handleCompleteOnboarding,
    handleStep4Navigate,
  } = useOnboardingWizard();

  return (
    <div className="min-h-screen bg-background text-foreground px-4 py-6 sm:py-10 flex flex-col items-center justify-center">
      <div className="w-full max-w-2xl space-y-6">
        {/* Header & Step Progress */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <BrandLogo variant="horizontal" className="h-8 w-auto" priority />

          <nav aria-label="Progreso de configuración inicial" className="flex items-center gap-2">
            {([1, 2, 3, 4] as OnboardingWizardStep[]).map((num) => {
              const isActive = step === num;
              const isCompleted = step > num;
              let stepPillClasses = 'bg-muted text-muted-foreground';
              if (isActive) {
                stepPillClasses = 'bg-ring text-white shadow-brand-glow-sm';
              } else if (isCompleted) {
                stepPillClasses = 'bg-accent text-accent-foreground';
              }
              return (
                <div
                  key={num}
                  aria-current={isActive ? 'step' : undefined}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition',
                    stepPillClasses,
                  )}
                >
                  <span className="tabular-nums">{num}</span>
                  <span className="hidden sm:inline">{STEP_LABELS[num]}</span>
                </div>
              );
            })}
          </nav>
        </header>

        {/* Loading Skeleton */}
        {loadingCurrencies && (
          <div
            data-testid="onboarding-loading-skeleton"
            className="bg-card rounded-xl border border-border p-4 sm:p-6 space-y-5"
          >
            <div className="space-y-2">
              <div className="h-7 w-2/3 bg-muted animate-pulse rounded-lg" />
              <div className="h-4 w-full bg-muted animate-pulse rounded-lg" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {Array.from({ length: 6 }).map((_, idx) => (
                <div key={idx} className="h-24 bg-muted animate-pulse rounded-xl" />
              ))}
            </div>
            <div className="flex justify-end">
              <div className="h-11 w-32 bg-muted animate-pulse rounded-lg" />
            </div>
          </div>
        )}

        {/* Load Error Banner */}
        {!loadingCurrencies && loadError && (
          <div
            role="alert"
            className="bg-card rounded-xl border border-destructive/40 p-6 space-y-4 text-center"
          >
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-destructive/10 text-destructive mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">Error al iniciar</h2>
              <p className="text-sm text-muted-foreground">{loadError}</p>
            </div>
            <button
              type="button"
              onClick={() => void loadCurrencies()}
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-lg bg-brand-gradient text-white font-semibold text-sm shadow-brand-glow-sm hover:opacity-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reintentar</span>
            </button>
          </div>
        )}

        {/* Wizard Steps */}
        {!loadingCurrencies && !loadError && selectedCurrency && (
          <>
            {step === 1 && (
              <StepBaseCurrency
                currencies={currencies}
                recommendedCode={recommendedCode}
                selectedCurrencyId={selectedCurrency.id}
                onSelectCurrency={handleSelectCurrency}
                onContinue={() => setStep(2)}
              />
            )}

            {step === 2 && (
              <StepMoneyAccounts
                selectedCurrency={selectedCurrency}
                accounts={accounts}
                onChangeAccounts={setAccounts}
                onBack={() => setStep(1)}
                onSkipZero={handleSkipZero}
                onContinue={() => setStep(3)}
              />
            )}

            {step === 3 && (
              <StepCreditCards
                selectedCurrency={selectedCurrency}
                wantsCreditCards={wantsCreditCards}
                creditCards={creditCards}
                isSubmitting={isSubmitting}
                submitError={submitError}
                onChangeWantsCreditCards={setWantsCreditCards}
                onChangeCreditCards={setCreditCards}
                onBack={() => {
                  setSubmitError(null);
                  setStep(2);
                }}
                onSubmit={(validatedCards) => void handleCompleteOnboarding(validatedCards)}
              />
            )}

            {step === 4 && completedResult && (
              <StepCelebration
                result={completedResult}
                selectedCurrency={selectedCurrency}
                onNavigate={handleStep4Navigate}
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}
