'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { AlertCircle, ArrowLeft, Banknote, CalendarClock, CreditCard, Pencil } from 'lucide-react';
import { CREDIT_CARD_BALANCE_TOLERANCE, CreditCardDetailResponse } from '@sistema-contable/shared';
import { api } from '../../../services/api';
import type { AccountOption } from '../../../types/account';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../../lib/utils';
import { KpiCard } from '../../../components/ui/KpiCard';
import { EditCreditCardModal } from '../../../components/credit-cards/EditCreditCardModal';
import { RecordCardPaymentModal } from '../../../components/credit-cards/RecordCardPaymentModal';
import { RecordCardRefundModal } from '../../../components/credit-cards/RecordCardRefundModal';
import { StatementCompactBar } from '../../../components/credit-cards/StatementCompactBar';
import { StatementMovementsList } from '../../../components/credit-cards/StatementMovementsList';
import { InstallmentPlansTab } from '../../../components/credit-cards/InstallmentPlansTab';
import { PaymentPlanningTab } from '../../../components/credit-cards/PaymentPlanningTab';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  formatCardDateShort,
} from '../../../components/credit-cards/credit-card-ui';

type DetailTab = 'statements' | 'installments' | 'planning';
type EditModalFocus = 'name' | 'balance' | 'dates' | null;

function resolveInitialTab(tabParam: string | null): DetailTab {
  if (tabParam === 'installments') return 'installments';
  if (tabParam === 'planning') return 'planning';
  return 'statements';
}

function resolveInitialEditFocus(editParam: string | null): EditModalFocus {
  if (editParam === 'balance') return 'balance';
  if (editParam === 'dates') return 'dates';
  if (editParam === 'true') return 'name';
  return null;
}

function formatNextPaymentDueValue(
  card: CreditCardDetailResponse['card'],
  cardCurrency: CurrencyInfo,
): string {
  if (card.nextPaymentDue === undefined) {
    return formatCurrency(card.activeStatement.forecastPayable, cardCurrency);
  }
  if (card.nextPaymentDue) {
    return formatCurrency(card.nextPaymentDue.amount, cardCurrency);
  }
  return formatCurrency(0, cardCurrency);
}

function formatNextPaymentDueFooter(
  card: CreditCardDetailResponse['card'],
  cardCurrency: CurrencyInfo,
): string {
  if (card.nextPaymentDue === undefined) {
    return `${card.activeStatement.label} · Vence ${formatCardDateShort(card.activeStatement.dueDate)}`;
  }
  if (!card.nextPaymentDue) {
    return 'Al día';
  }
  const paidSuffix =
    card.nextPaymentDue.paidAmount > 0
      ? ` · Ya pagado ${formatCurrency(card.nextPaymentDue.paidAmount, cardCurrency)}`
      : '';
  return `${card.nextPaymentDue.label} · Vence ${formatCardDateShort(card.nextPaymentDue.dueDate)}${paidSuffix}`;
}

function getDebtFooterText(
  card: CreditCardDetailResponse['card'],
  cardCurrency: CurrencyInfo,
): string {
  const futureFormatted = formatCurrency(card.futureInstallments, cardCurrency);
  if (card.totalDebt < -CREDIT_CARD_BALANCE_TOLERANCE) {
    return `Saldo a favor · ${futureFormatted} en cuotas por vencer`;
  }
  return `Incluye ${futureFormatted} en cuotas por vencer`;
}

export default function CreditCardDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const cardId = params?.id || '';

  const initialPeriodParam = searchParams.get('period') || '';
  const initialTabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<DetailTab>(() => resolveInitialTab(initialTabParam));
  const [selectedPeriod, setSelectedPeriod] = useState<string>(initialPeriodParam);
  const [detail, setDetail] = useState<CreditCardDetailResponse | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [editModalFocus, setEditModalFocus] = useState<EditModalFocus>(() =>
    resolveInitialEditFocus(searchParams.get('edit')),
  );
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);

  const loadData = useCallback(
    async (periodOverride?: string) => {
      if (!cardId) return;
      try {
        setError('');
        const [ccDetail, accRes] = await Promise.all([
          api.creditCards.get(cardId, periodOverride || selectedPeriod || undefined),
          api.accounts.summary(),
        ]);
        setDetail(ccDetail);
        if (!periodOverride && !selectedPeriod && ccDetail?.selectedCycle?.period) {
          setSelectedPeriod(ccDetail.selectedCycle.period);
        }
        setAccounts(Array.isArray(accRes) ? accRes : accRes?.accounts || []);
      } catch (err: unknown) {
        setError(getErrorMessage(err, 'No se pudo cargar la tarjeta de crédito.'));
      } finally {
        setLoading(false);
      }
    },
    [cardId, selectedPeriod],
  );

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

  const handleCycleChange = (nextPeriod: string) => {
    setSelectedPeriod(nextPeriod);
    void loadData(nextPeriod);
  };

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6 animate-pulse">
        <div className="h-8 w-64 rounded-lg bg-muted" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="h-28 rounded-xl bg-muted border border-border" />
          <div className="h-28 rounded-xl bg-muted border border-border" />
          <div className="h-28 rounded-xl bg-muted border border-border" />
        </div>
        <div className="h-32 rounded-xl bg-muted border border-border" />
        <div className="h-64 rounded-xl bg-muted border border-border" />
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="max-w-4xl mx-auto p-6 space-y-4">
        <Link
          href="/credit-cards"
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a Tarjetas</span>
        </Link>
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">
          {error || 'Tarjeta no encontrada.'}
        </div>
      </div>
    );
  }

  const { card, cycles, selectedCycle, installmentPlans } = detail;

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <Link
            href="/credit-cards"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Volver a Tarjetas</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
              {card.name}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-muted text-muted-foreground">
              {card.currencyCode}
            </span>
            {card.status === 'INACTIVE' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-muted text-muted-foreground">
                Archivada
              </span>
            )}
          </div>

          <p className="text-xs text-muted-foreground tabular-nums">
            Cierre día {card.defaultClosingDay} · Vencimiento día {card.defaultDueDay}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setEditModalFocus('name')}
            className={CC_BTN_SECONDARY}
          >
            <Pencil className="w-4 h-4 text-muted-foreground" />
            <span>Editar</span>
          </button>

          {card.status === 'ACTIVE' && (
            <button
              type="button"
              onClick={() => setShowPaymentModal(true)}
              className={cn(CC_BTN_PRIMARY, 'px-5')}
            >
              <Banknote className="w-4 h-4" />
              <span>Pagar tarjeta</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 flex items-center gap-2.5 text-sm text-rose-700 dark:text-rose-300"
        >
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 3 Card KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard
          variant="hero"
          label="Deuda Total"
          value={formatCurrency(card.totalDebt, cardCurrency)}
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          badge={
            card.totalDebt < -CREDIT_CARD_BALANCE_TOLERANCE ? (
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-400/20 text-white border border-white/30 shrink-0">
                Saldo a favor
              </span>
            ) : undefined
          }
          icon={<CreditCard className="w-5 h-5 text-white/80" />}
          footer={
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-white/85 tabular-nums">
                {getDebtFooterText(card, cardCurrency)}
              </p>
              {card.status === 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => setEditModalFocus('balance')}
                  className="text-xs font-semibold text-white underline underline-offset-2 hover:opacity-90 cursor-pointer shrink-0"
                >
                  Editar saldo
                </button>
              )}
            </div>
          }
        />

        <KpiCard
          label="Línea Disponible"
          value={
            card.availableCredit !== null
              ? formatCurrency(card.availableCredit, cardCurrency)
              : 'Sin límite'
          }
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          icon={<Banknote className="w-5 h-5 text-muted-foreground" />}
          footer={
            card.utilizationPct !== null && card.creditLimit !== null ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                  <span>{card.utilizationPct}% usado</span>
                  <span>de {formatCurrency(card.creditLimit, cardCurrency)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      card.utilizationPct >= 85
                        ? 'bg-rose-500'
                        : 'bg-indigo-600 dark:bg-indigo-500',
                    )}
                    style={{ width: `${Math.min(100, card.utilizationPct)}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Línea de crédito sin definir</p>
            )
          }
        />

        <KpiCard
          label="Próximo Vencimiento"
          value={formatNextPaymentDueValue(card, cardCurrency)}
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          icon={<CalendarClock className="w-5 h-5 text-muted-foreground" />}
          footer={
            <p className="text-xs text-muted-foreground tabular-nums">
              {formatNextPaymentDueFooter(card, cardCurrency)}
            </p>
          }
        />
      </div>

      {/* Segmented Tabs */}
      <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-muted/70 p-1 border border-border">
        <button
          type="button"
          onClick={() => setActiveTab('statements')}
          className={cn(
            'min-h-11 sm:min-h-9 px-4 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            activeTab === 'statements'
              ? 'bg-card text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Extractos y movimientos
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('installments')}
          className={cn(
            'min-h-11 sm:min-h-9 px-4 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            activeTab === 'installments'
              ? 'bg-card text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Cuotas ({card.activeInstallmentPlansCount})
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('planning')}
          className={cn(
            'min-h-11 sm:min-h-9 px-4 py-2 sm:py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            activeTab === 'planning'
              ? 'bg-card text-indigo-600 dark:text-indigo-400 shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          Planificación
        </button>
      </div>

      {activeTab === 'statements' && (
        <div className="space-y-4">
          <StatementCompactBar
            statement={selectedCycle}
            currency={cardCurrency}
            cycles={cycles}
            onCycleChange={handleCycleChange}
            actionHref={`/credit-cards/${card.id}/statements/${selectedCycle.period}`}
            actionLabel="Ajustar resumen"
            onEditOpenDates={
              card.status === 'ACTIVE' ? () => setEditModalFocus('dates') : undefined
            }
          />

          <StatementMovementsList
            movements={selectedCycle.movements}
            currency={cardCurrency}
            liabilityAccountId={card.liabilityAccountId}
            cardId={card.id}
            selectedPeriod={selectedCycle.period}
            onUpdated={(updated) => setDetail(updated)}
            onReload={() => loadData(selectedCycle.period)}
            onOpenRefundModal={() => setShowRefundModal(true)}
          />
        </div>
      )}

      {activeTab === 'installments' && (
        <InstallmentPlansTab
          card={card}
          plans={installmentPlans}
          currency={cardCurrency}
          onOpenNewPurchaseWizard={() => {
            router.push(`/credit-cards/${card.id}/installments/new`);
          }}
        />
      )}

      {activeTab === 'planning' && <PaymentPlanningTab card={card} currency={cardCurrency} />}

      <EditCreditCardModal
        isOpen={editModalFocus !== null}
        onClose={() => {
          setEditModalFocus(null);
          if (searchParams.get('edit')) {
            const nextParams = new URLSearchParams(searchParams.toString());
            nextParams.delete('edit');
            const qs = nextParams.toString();
            const querySuffix = qs ? `?${qs}` : '';
            router.replace(`/credit-cards/${card.id}${querySuffix}`);
          }
        }}
        card={card}
        openCycle={cycles.find((c) => c.derivedStatus === 'OPEN') || null}
        accounts={accounts}
        initialFocus={editModalFocus || 'name'}
        onAccountsChanged={setAccounts}
        onUpdated={(updated) => setDetail(updated)}
        onDeleted={() => router.push('/credit-cards')}
      />

      <RecordCardPaymentModal
        isOpen={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        card={card}
        accounts={accounts}
        onSuccess={(updated) => setDetail(updated)}
      />

      <RecordCardRefundModal
        isOpen={showRefundModal}
        onClose={() => setShowRefundModal(false)}
        card={card}
        accounts={accounts}
        onSuccess={(updated) => setDetail(updated)}
      />
    </div>
  );
}
