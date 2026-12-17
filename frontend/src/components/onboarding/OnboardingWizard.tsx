'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, RefreshCw } from 'lucide-react';
import {
  AuthErrorCode,
  CompleteOnboardingResponse,
  CurrencySummary,
  OnboardingCreditCardInput,
  SupportedCurrencyCode,
} from '@sistema-contable/shared';
import BrandLogo from '@/components/brand/BrandLogo';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/services/api';
import { cn } from '@/lib/utils';
import { detectRecommendedCurrencyCode, parseAmountInput } from './currency-detection';
import StepBaseCurrency from './StepBaseCurrency';
import StepMoneyAccounts, { OnboardingAccountDraft } from './StepMoneyAccounts';
import StepCreditCards, { OnboardingCreditCardDraft } from './StepCreditCards';
import StepCelebration from './StepCelebration';

export { detectRecommendedCurrencyCode } from './currency-detection';

type WizardStep = 1 | 2 | 3 | 4;

const STEP_LABELS: Record<WizardStep, string> = {
  1: 'Moneda',
  2: 'Cuentas',
  3: 'Tarjetas',
  4: 'Listo',
};

export default function OnboardingWizard() {
  const router = useRouter();
  const { refreshUser, setUserProfile } = useAuth();

  const [step, setStep] = useState<WizardStep>(1);
  const [currencies, setCurrencies] = useState<CurrencySummary[]>([]);
  const [recommendedCode, setRecommendedCode] = useState<SupportedCurrencyCode>('USD');
  const [selectedCurrencyId, setSelectedCurrencyId] = useState<string>('');
  const [loadingCurrencies, setLoadingCurrencies] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [accounts, setAccounts] = useState<OnboardingAccountDraft[]>([]);
  const [wantsCreditCards, setWantsCreditCards] = useState<boolean>(false);
  const [creditCards, setCreditCards] = useState<OnboardingCreditCardDraft[]>([]);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<CompleteOnboardingResponse | null>(null);

  const loadCurrencies = useCallback(async () => {
    try {
      setLoadingCurrencies(true);
      setLoadError(null);
      const detected = detectRecommendedCurrencyCode();
      setRecommendedCode(detected);

      const list = (await api.currencies.list()) as CurrencySummary[];
      const safeList = Array.isArray(list) ? list : [];
      setCurrencies(safeList);

      const match = safeList.find((c) => c.code === detected) || safeList[0];
      if (match) {
        setSelectedCurrencyId((prev) => prev || match.id);
      }
    } catch (err: any) {
      setLoadError(err?.message || 'No pudimos cargar las monedas disponibles.');
    } finally {
      setLoadingCurrencies(false);
    }
  }, []);

  useEffect(() => {
    void loadCurrencies();
  }, [loadCurrencies]);

  const selectedCurrency =
    currencies.find((c) => c.id === selectedCurrencyId) || currencies[0] || null;

  const handleSelectCurrency = (currencyId: string) => {
    if (currencyId !== selectedCurrencyId) {
      setSelectedCurrencyId(currencyId);
      setAccounts([]);
      setCreditCards([]);
    }
  };

  const handleSkipZero = () => {
    setAccounts((prev) => prev.map((acc) => ({ ...acc, balanceInput: '0' })));
    setStep(3);
  };

  const handleCompleteOnboarding = async (validatedCards: OnboardingCreditCardInput[]) => {
    if (!selectedCurrency) return;

    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const response = await api.onboarding.complete({
        baseCurrencyId: selectedCurrency.id,
        accounts: accounts.map((acc) => ({
          name: acc.name.trim(),
          currencyId: selectedCurrency.id,
          initialBalance: parseAmountInput(acc.balanceInput) || 0,
        })),
        creditCards: validatedCards,
      });

      // Keep completedResult in local state so Step 4 renders before AuthContext triggers route guard.
      setCompletedResult(response);
      setStep(4);
    } catch (err: any) {
      if (err?.status === 409 || err?.code === AuthErrorCode.ONBOARDING_ALREADY_COMPLETED) {
        await refreshUser();
        router.replace('/transactions');
        return;
      }
      setSubmitError(err?.message || 'No pudimos completar tu configuración inicial.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStep4Navigate = (targetPath: '/transactions/new' | '/transactions') => {
    if (completedResult) {
      setUserProfile(completedResult.user);
    }
    router.push(targetPath);
  };

  return (
    <div className="min-h-screen bg-background text-foreground px-4 py-6 sm:py-10 flex flex-col items-center justify-center">
      <div className="w-full max-w-2xl space-y-6">
        {/* Header & Step Progress */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <BrandLogo variant="horizontal" className="h-8 w-auto" priority />

          <nav aria-label="Progreso de configuración inicial" className="flex items-center gap-2">
            {([1, 2, 3, 4] as WizardStep[]).map((num) => {
              const isActive = step === num;
              const isCompleted = step > num;
              return (
                <div
                  key={num}
                  aria-current={isActive ? 'step' : undefined}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition',
                    isActive
                      ? 'bg-primary text-primary-foreground'
                      : isCompleted
                        ? 'bg-secondary text-secondary-foreground'
                        : 'bg-muted text-muted-foreground',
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
              className="inline-flex items-center justify-center gap-2 min-h-11 px-5 py-2.5 rounded-lg bg-primary text-primary-foreground font-semibold text-sm hover:bg-primary/90 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
