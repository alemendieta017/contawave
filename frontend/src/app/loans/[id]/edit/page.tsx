'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { LoanDto } from '@sistema-contable/shared';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { api } from '../../../../services/api';
import type { AccountOption } from '../../../../types/account';
import LoanPlanForm, { type CurrencyItem } from '../../../../components/loans/LoanPlanForm';
import { extractAccountsList } from '../../../../components/loans/loan-ui';

function EditLoanSkeleton() {
  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6 animate-pulse">
      <div className="space-y-2">
        <div className="h-4 w-36 rounded-lg bg-muted" />
        <div className="h-8 w-72 rounded-lg bg-muted" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 h-96 rounded-xl bg-muted border border-border" />
        <div className="lg:col-span-7 h-96 rounded-xl bg-muted border border-border" />
      </div>
    </div>
  );
}

function EditLoanContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const loanId = String(params?.id || '');
  const initialIntent = searchParams?.get('intent') === 'prepay' ? 'prepay' : undefined;

  const [loan, setLoan] = useState<LoanDto | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadData = useCallback(async () => {
    if (!loanId) return;
    try {
      setLoading(true);
      setError('');
      const [loanData, accountsRes, currenciesRes] = await Promise.all([
        api.loans.get(loanId),
        api.accounts.summary(),
        api.currencies.list(),
      ]);
      setLoan(loanData);
      setAccounts(extractAccountsList(accountsRes));
      setCurrencies(Array.isArray(currenciesRes) ? currenciesRes : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el préstamo para edición.');
    } finally {
      setLoading(false);
    }
  }, [loanId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  if (loading) {
    return <EditLoanSkeleton />;
  }

  if (error || !loan) {
    return (
      <div className="max-w-3xl mx-auto p-4 md:p-8 space-y-4">
        <Link
          href={loanId ? `/loans/${loanId}` : '/loans'}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver al préstamo
        </Link>
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-5 flex items-start justify-between gap-3 text-sm text-rose-700 dark:text-rose-300"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{error || 'Préstamo no encontrado.'}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="text-xs font-semibold underline shrink-0 cursor-pointer"
          >
            Reintentar
          </button>
        </div>
      </div>
    );
  }

  return (
    <LoanPlanForm
      mode="edit"
      initialLoan={loan}
      initialIntent={initialIntent}
      accounts={accounts}
      currencies={currencies}
      onAccountsChanged={setAccounts}
    />
  );
}

export default function EditLoanPage() {
  return (
    <Suspense fallback={<EditLoanSkeleton />}>
      <EditLoanContent />
    </Suspense>
  );
}
