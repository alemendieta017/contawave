'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import type { CreditCardDetailResponse } from '@sistema-contable/shared';
import { api } from '../../../../../services/api';
import type { AccountOption } from '../../../../../types/account';
import { getErrorMessage, type CurrencyInfo } from '../../../../../lib/utils';
import {
  CreditCardInstallmentWizard,
  type CreditCardInstallmentWizardResult,
} from '../../../../../components/credit-cards/CreditCardInstallmentWizard';
import { getTodayLocalIso } from '../../../../../components/credit-cards/credit-card-ui';

function getClosedOpeningStatement(card: CreditCardDetailResponse['card']) {
  if (card.nextPaymentDue?.derivedStatus !== 'CLOSED') {
    return null;
  }
  return {
    period: card.nextPaymentDue.period,
    closingDate: card.nextPaymentDue.closingDate,
    dueDate: card.nextPaymentDue.dueDate,
  };
}

function NewInstallmentPlanContent() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const cardId = params?.id || '';

  const [detail, setDetail] = useState<CreditCardDetailResponse | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const amountParam = searchParams.get('amount');
  const descriptionParam = searchParams.get('description');
  const dateParam = searchParams.get('date');
  const expenseAccountIdParam = searchParams.get('expenseAccountId');
  const situationParam = searchParams.get('situation');

  const initialMode: 'PREEXISTING' | 'NEW_PURCHASE' =
    situationParam === 'PREEXISTING' ? 'PREEXISTING' : 'NEW_PURCHASE';

  const loadData = useCallback(async () => {
    if (!cardId) return;
    try {
      setError('');
      const [ccDetail, accRes] = await Promise.all([
        api.creditCards.get(cardId),
        api.accounts.summary(),
      ]);
      setDetail(ccDetail);
      setAccounts(Array.isArray(accRes) ? accRes : accRes?.accounts || []);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo cargar la tarjeta de crédito.'));
    } finally {
      setLoading(false);
    }
  }, [cardId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const cardCurrency = useMemo<CurrencyInfo>(() => {
    if (!detail) return { code: 'PYG', symbol: '₲', decimalPlaces: 0 };
    return {
      code: detail.card.currencyCode,
      symbol: detail.card.currencySymbol,
      decimalPlaces: detail.card.decimalPlaces,
    };
  }, [detail]);

  const parsedAmount = Number(amountParam);
  const hasPrefillAmount =
    amountParam !== null && amountParam !== '' && Number.isFinite(parsedAmount) && parsedAmount > 0;

  const initialValue = useMemo(() => {
    if (!descriptionParam && !dateParam && !expenseAccountIdParam && !hasPrefillAmount) {
      return undefined;
    }
    return {
      description: descriptionParam || undefined,
      purchaseDate: dateParam || undefined,
      categoryAccountId: expenseAccountIdParam || null,
      capitalAmount: hasPrefillAmount ? parsedAmount : undefined,
      baseInput: hasPrefillAmount ? ('CAPITAL' as const) : undefined,
    };
  }, [descriptionParam, dateParam, expenseAccountIdParam, hasPrefillAmount, parsedAmount]);

  const handleConfirm = async (result: CreditCardInstallmentWizardResult) => {
    if (!detail) return;
    setError('');
    setSubmitting(true);
    try {
      const isPreexisting = result.isPreexisting;
      const canReclassify = isPreexisting && (detail.card.openingBalanceRemaining ?? 0) > 0;
      await api.creditCards.createInstallmentPlan(detail.card.id, {
        description: result.description,
        purchaseDate: result.purchaseDate || getTodayLocalIso(),
        categoryAccountId: isPreexisting ? null : result.categoryAccountId || null,
        totalCapital: result.totalCapital,
        startInstallmentNumber: result.startInstallmentNumber,
        installmentsCount: result.installmentsCount,
        firstStatementPeriod: result.firstStatementPeriod,
        withInterest: result.withInterest,
        annualRate: result.annualRate,
        isEstimated: result.isEstimated,
        chargeRules: result.chargeRules,
        calculatorMeta: result.calculatorMeta,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 0,
        isPreexisting,
        reclassifyFromOpeningBalance: canReclassify,
        installments: result.installments,
      });
      router.push(`/credit-cards/${detail.card.id}?tab=installments`);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo guardar el plan de cuotas.'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-11 w-64 rounded-lg bg-muted" />
        <div className="h-96 rounded-xl bg-muted border border-border" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="max-w-2xl space-y-4">
        <div className="flex items-center gap-3">
          <Link
            href={cardId ? `/credit-cards/${cardId}?tab=installments` : '/credit-cards'}
            aria-label="Volver a Cuotas"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Agregar compra en cuotas
          </h1>
        </div>
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">
          {error || 'Tarjeta de crédito no encontrada.'}
        </div>
      </div>
    );
  }

  const { card, cycles } = detail;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <Link
          href={`/credit-cards/${card.id}?tab=installments`}
          aria-label="Volver a Cuotas"
          className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-border bg-card text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
            Agregar compra en cuotas
          </h1>
          <p className="truncate text-xs text-muted-foreground">
            {card.name} · {card.currencyCode}
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      <CreditCardInstallmentWizard
        mode={initialMode}
        currency={cardCurrency}
        defaultClosingDay={card.defaultClosingDay}
        defaultDueDay={card.defaultDueDay}
        openCyclePeriod={
          cycles.find((c) => c.derivedStatus === 'OPEN')?.period || card.activePeriod
        }
        closedOpeningStatement={getClosedOpeningStatement(card)}
        accounts={accounts}
        initialValue={initialValue}
        submitting={submitting}
        onCancel={() => router.push(`/credit-cards/${card.id}?tab=installments`)}
        onConfirm={handleConfirm}
      />
    </div>
  );
}

export default function NewInstallmentPlanPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 animate-pulse">
          <div className="h-11 w-64 rounded-lg bg-muted" />
          <div className="h-96 rounded-xl bg-muted border border-border" />
        </div>
      }
    >
      <NewInstallmentPlanContent />
    </Suspense>
  );
}
