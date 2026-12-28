'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AuthErrorCode,
  CompleteOnboardingResponse,
  CurrencySummary,
  OnboardingCreditCardInput,
  SupportedCurrencyCode,
} from '@sistema-contable/shared';
import { useAuth } from '@/context/AuthContext';
import { api } from '@/services/api';
import { APP_ROUTES } from '@/lib/routes';
import { getErrorMessage } from '@/lib/utils';
import {
  detectRecommendedCurrencyCode,
  parseAmountInput,
} from '@/components/onboarding/currency-detection';
import type { OnboardingAccountDraft } from '@/components/onboarding/StepMoneyAccounts';
import type { OnboardingCreditCardDraft } from '@/components/onboarding/StepCreditCards';

export type OnboardingWizardStep = 1 | 2 | 3 | 4;
export type Step4NavigationTarget = typeof APP_ROUTES.NEW_TRANSACTION | typeof APP_ROUTES.DASHBOARD;

export function useOnboardingWizard() {
  const router = useRouter();
  const { refreshUser, completeOnboarding } = useAuth();

  const [step, setStep] = useState<OnboardingWizardStep>(1);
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
    } catch (err: unknown) {
      setLoadError(getErrorMessage(err, 'No pudimos cargar las monedas disponibles.'));
    } finally {
      setLoadingCurrencies(false);
    }
  }, []);

  useEffect(() => {
    void loadCurrencies();
  }, [loadCurrencies]);

  const selectedCurrency =
    currencies.find((c) => c.id === selectedCurrencyId) || currencies[0] || null;

  const handleSelectCurrency = useCallback(
    (currencyId: string) => {
      if (currencyId !== selectedCurrencyId) {
        setSelectedCurrencyId(currencyId);
        setAccounts([]);
        setCreditCards([]);
      }
    },
    [selectedCurrencyId],
  );

  const handleSkipZero = useCallback(() => {
    setAccounts((prev) =>
      prev
        .filter((acc) => acc.name.trim().length > 0)
        .map((acc) => ({ ...acc, balanceInput: '0' })),
    );
    setStep(3);
  }, []);

  const handleCompleteOnboarding = useCallback(
    async (validatedCards: OnboardingCreditCardInput[]) => {
      if (!selectedCurrency) return;

      setIsSubmitting(true);
      setSubmitError(null);

      try {
        const response = await api.onboarding.complete({
          baseCurrencyId: selectedCurrency.id,
          accounts: accounts.map((acc) => ({
            name: acc.name.trim(),
            currencyId: selectedCurrency.id,
            initialBalance: parseAmountInput(acc.balanceInput, selectedCurrency.decimalPlaces) || 0,
          })),
          creditCards: validatedCards,
        });

        // Hold completedResult locally so Step 4 renders before MainLayout handles redirect.
        setCompletedResult(response);
        setStep(4);
      } catch (err: unknown) {
        const apiErr =
          typeof err === 'object' && err !== null
            ? (err as { status?: number; code?: string })
            : {};
        if (apiErr.status === 409 || apiErr.code === AuthErrorCode.ONBOARDING_ALREADY_COMPLETED) {
          await refreshUser();
          router.replace(APP_ROUTES.DASHBOARD);
          return;
        }
        setSubmitError(getErrorMessage(err, 'No pudimos completar tu configuración inicial.'));
      } finally {
        setIsSubmitting(false);
      }
    },
    [accounts, refreshUser, router, selectedCurrency],
  );

  const handleStep4Navigate = useCallback(
    (targetPath: Step4NavigationTarget) => {
      if (completedResult) {
        completeOnboarding(completedResult.user, targetPath);
      } else {
        router.push(targetPath);
      }
    },
    [completedResult, completeOnboarding, router],
  );

  return {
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
  };
}
