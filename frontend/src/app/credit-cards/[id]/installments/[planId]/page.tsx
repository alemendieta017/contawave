'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { CreditCardDetailResponse } from '@sistema-contable/shared';
import { api } from '../../../../../services/api';
import type { AccountOption } from '../../../../../types/account';
import { getErrorMessage } from '../../../../../lib/utils';
import { InstallmentPlanDetailWorkspace } from '../../../../../components/credit-cards/InstallmentPlanDetailWorkspace';

export default function InstallmentPlanDetailPage() {
  const params = useParams<{ id: string; planId: string }>();
  const router = useRouter();
  const cardId = params?.id || '';
  const planId = params?.planId || '';

  const [detail, setDetail] = useState<CreditCardDetailResponse | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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
      setError(getErrorMessage(err, 'No se pudo cargar el plan de cuotas.'));
    } finally {
      setLoading(false);
    }
  }, [cardId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto p-4 md:p-8 space-y-6 animate-pulse">
        <div className="h-8 w-64 rounded-lg bg-muted" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-28 rounded-xl bg-muted border border-border" />
          <div className="h-28 rounded-xl bg-muted border border-border" />
          <div className="h-28 rounded-xl bg-muted border border-border" />
        </div>
        <div className="h-64 rounded-xl bg-muted border border-border" />
      </div>
    );
  }

  const plan = detail?.installmentPlans.find((p) => p.id === planId) || null;

  if (!detail || !plan) {
    return (
      <div className="max-w-4xl mx-auto p-6 space-y-4">
        <Link
          href={cardId ? `/credit-cards/${cardId}?tab=installments` : '/credit-cards'}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a Cuotas</span>
        </Link>
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">
          {error || 'Plan de cuotas no encontrado.'}
        </div>
      </div>
    );
  }

  const planKey = [
    plan.id,
    plan.status,
    plan.description,
    plan.totalCapital,
    plan.annualRate ?? 0,
    plan.isEstimated ? 1 : 0,
    plan.chargeRules?.length ?? 0,
    (plan.installments ?? [])
      .map((i) => `${i.id}:${i.principalAmount}:${i.interestAmount}:${i.isLocked ? 1 : 0}`)
      .join(','),
  ].join('|');

  return (
    <InstallmentPlanDetailWorkspace
      key={planKey}
      detail={detail}
      plan={plan}
      accounts={accounts}
      onUpdated={(updated) => setDetail(updated)}
      onDeleted={() => router.push(`/credit-cards/${cardId}?tab=installments`)}
    />
  );
}
