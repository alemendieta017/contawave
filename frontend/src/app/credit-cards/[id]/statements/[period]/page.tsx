'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import { CreditCardDetailResponse } from '@sistema-contable/shared';
import { api } from '../../../../../services/api';
import type { AccountOption } from '../../../../../types/account';
import { getErrorMessage } from '../../../../../lib/utils';
import { StatementCloseWorkspace } from '../../../../../components/credit-cards/StatementCloseWorkspace';

export default function CreditCardStatementClosePage() {
  const params = useParams<{ id: string; period: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();

  const cardId = params?.id || '';
  const period = params?.period || '';
  const sequentialMode = searchParams.get('mode') === 'sequential';
  const openAdjust = searchParams.get('openAdjust') === 'true';

  const [detail, setDetail] = useState<CreditCardDetailResponse | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(
    async (targetPeriod?: string) => {
      if (!cardId || !period) return;
      try {
        setError('');
        const [ccDetail, accRes] = await Promise.all([
          api.creditCards.get(cardId, targetPeriod || period),
          api.accounts.summary(),
        ]);
        setDetail(ccDetail);
        setAccounts(Array.isArray(accRes) ? accRes : accRes?.accounts || []);
      } catch (err: unknown) {
        setError(getErrorMessage(err, 'No se pudo cargar el extracto.'));
      } finally {
        setLoading(false);
      }
    },
    [cardId, period],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6 animate-pulse">
        <div className="h-8 w-64 rounded-lg bg-muted" />
        <div className="h-40 rounded-xl bg-muted border border-border" />
        <div className="h-64 rounded-xl bg-muted border border-border" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="max-w-4xl mx-auto p-6 space-y-4">
        <Link
          href={`/credit-cards/${cardId}`}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a la tarjeta</span>
        </Link>
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">
          {error || 'Extracto no encontrado.'}
        </div>
      </div>
    );
  }

  return (
    <StatementCloseWorkspace
      detail={detail}
      accounts={accounts}
      period={period}
      sequentialMode={sequentialMode}
      initialOpenAdjust={openAdjust}
      onReload={loadData}
      onNavigatePeriod={(nextPeriod, sequential) =>
        router.push(
          `/credit-cards/${cardId}/statements/${nextPeriod}${sequential ? '?mode=sequential' : ''}`,
        )
      }
      onExitToCard={() => router.push(`/credit-cards/${cardId}?period=${period}`)}
    />
  );
}
