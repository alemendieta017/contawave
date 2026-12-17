'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CalendarClock,
  CreditCard,
  Settings,
} from 'lucide-react';
import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardDetailResponse,
  CreditCardInstallmentPlanDto,
} from '@sistema-contable/shared';
import { api } from '../../../services/api';
import type { AccountOption } from '../../../types/account';
import { cn, formatCurrency, type CurrencyInfo } from '../../../lib/utils';
import { KpiCard } from '../../../components/ui/KpiCard';
import { CreditCardConfigModal } from '../../../components/credit-cards/CreditCardConfigModal';
import { RecordCardPaymentModal } from '../../../components/credit-cards/RecordCardPaymentModal';
import { RecordCardRefundModal } from '../../../components/credit-cards/RecordCardRefundModal';
import { PreexistingInstallmentModal } from '../../../components/credit-cards/PreexistingInstallmentModal';
import { StatementCompactBar } from '../../../components/credit-cards/StatementCompactBar';
import { StatementMovementsList } from '../../../components/credit-cards/StatementMovementsList';
import { InstallmentPlansTab } from '../../../components/credit-cards/InstallmentPlansTab';
import { DecayInstallmentModal } from '../../../components/credit-cards/DecayInstallmentModal';
import { RefundInstallmentModal } from '../../../components/credit-cards/RefundInstallmentModal';
import { PaymentPlanningTab } from '../../../components/credit-cards/PaymentPlanningTab';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  formatCardDateShort,
  getStatementPrimaryCtaLabel,
} from '../../../components/credit-cards/credit-card-ui';

type DetailTab = 'statements' | 'installments' | 'planning';

export default function CreditCardDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const cardId = params?.id || '';

  const initialPeriodParam = searchParams.get('period') || '';
  const initialTabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<DetailTab>(
    initialTabParam === 'installments'
      ? 'installments'
      : initialTabParam === 'planning'
        ? 'planning'
        : 'statements',
  );
  const [selectedPeriod, setSelectedPeriod] = useState<string>(initialPeriodParam);
  const [detail, setDetail] = useState<CreditCardDetailResponse | null>(null);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [showConfigModal, setShowConfigModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [showPreexistingModal, setShowPreexistingModal] = useState(false);
  const [decayPlanTarget, setDecayPlanTarget] = useState<CreditCardInstallmentPlanDto | null>(null);
  const [refundPlanTarget, setRefundPlanTarget] = useState<CreditCardInstallmentPlanDto | null>(
    null,
  );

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
      } catch (err: any) {
        setError(err?.message || 'No se pudo cargar la tarjeta de crédito.');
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

  const handleDeleteInstallmentPlan = async (planId: string) => {
    if (!detail) return;
    const updated = await api.creditCards.deleteInstallmentPlan(detail.card.id, planId);
    setDetail(updated);
  };

  const handleDecayPlan = async (
    planId: string,
    payload: { decayDate: string; decayFee: number; feeExpenseAccountId?: string | null },
  ) => {
    if (!detail) return;
    const updated = await api.creditCards.decayInstallmentPlan(detail.card.id, planId, payload);
    setDetail(updated);
  };

  const handleRefundPlan = async (
    planId: string,
    payload: { refundDate: string; counterpartAccountId?: string | null },
  ) => {
    if (!detail) return;
    const updated = await api.creditCards.refundInstallmentPlan(detail.card.id, planId, payload);
    setDetail(updated);
  };

  const handleUndoTermination = async (planId: string) => {
    if (!detail) return;
    const updated = await api.creditCards.undoInstallmentPlanTermination(detail.card.id, planId);
    setDetail(updated);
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
  const primaryStatementCta = getStatementPrimaryCtaLabel(
    selectedCycle.derivedStatus,
    card.pendingCloseCount,
  );
  const oldestPendingPeriod = card.pendingClosePeriods[0];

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
            Cierre aprox. día {card.defaultClosingDay} · Vencimiento aprox. día {card.defaultDueDay}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowConfigModal(true)}
            className={CC_BTN_SECONDARY}
          >
            <Settings className="w-4 h-4 text-muted-foreground" />
            <span>Configurar</span>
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

      {/* Banners for multi-pending or needs_review */}
      {card.pendingCloseCount >= 2 && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-900 dark:text-amber-200">
            <strong>Tienes {card.pendingCloseCount} extractos pendientes de cierre.</strong> Cierra
            el último para ponerte al día.
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Link
              href={`/credit-cards/${card.id}/statements/${card.pendingClosePeriods[card.pendingClosePeriods.length - 1]}`}
              className="inline-flex items-center justify-center min-h-11 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition"
            >
              Cerrar último extracto
            </Link>
            {oldestPendingPeriod && (
              <Link
                href={`/credit-cards/${card.id}/statements/${oldestPendingPeriod}?mode=sequential`}
                className={CC_BTN_SECONDARY}
              >
                Cerrar mes a mes
              </Link>
            )}
          </div>
        </div>
      )}

      {selectedCycle.derivedStatus === 'NEEDS_REVIEW' && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-amber-900 dark:text-amber-200">
            <strong>Extracto con cambios:</strong> se modificó o eliminó un movimiento después de
            cerrar este extracto.
          </div>
          <Link
            href={`/credit-cards/${card.id}/statements/${selectedCycle.period}`}
            className="inline-flex items-center justify-center min-h-11 px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold transition shrink-0"
          >
            Revisar extracto
          </Link>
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
            <p className="text-xs text-white/85 tabular-nums">
              {card.totalDebt < -CREDIT_CARD_BALANCE_TOLERANCE
                ? `Saldo a favor · ${formatCurrency(card.futureInstallments, cardCurrency)} en cuotas por vencer`
                : `Incluye ${formatCurrency(card.futureInstallments, cardCurrency)} en cuotas por vencer`}
            </p>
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
          value={formatCurrency(card.activeStatement.forecastPayable, cardCurrency)}
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          icon={<CalendarClock className="w-5 h-5 text-muted-foreground" />}
          footer={
            <p className="text-xs text-muted-foreground tabular-nums">
              {card.activeStatement.label} · Vence{' '}
              {formatCardDateShort(card.activeStatement.dueDate)}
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
            actionLabel={primaryStatementCta}
          />

          <StatementMovementsList
            movements={selectedCycle.movements}
            currency={cardCurrency}
            liabilityAccountId={card.liabilityAccountId}
            cardId={card.id}
            onOpenRefundModal={() => setShowRefundModal(true)}
          />
        </div>
      )}

      {activeTab === 'installments' && (
        <InstallmentPlansTab
          card={card}
          plans={installmentPlans}
          currency={cardCurrency}
          onOpenPreexistingModal={() => setShowPreexistingModal(true)}
          onDeletePlan={handleDeleteInstallmentPlan}
          onOpenDecayModal={(p) => setDecayPlanTarget(p)}
          onOpenRefundModal={(p) => setRefundPlanTarget(p)}
          onUndoTermination={handleUndoTermination}
        />
      )}

      {activeTab === 'planning' && <PaymentPlanningTab card={card} currency={cardCurrency} />}

      <CreditCardConfigModal
        isOpen={showConfigModal}
        onClose={() => setShowConfigModal(false)}
        card={card}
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

      <PreexistingInstallmentModal
        isOpen={showPreexistingModal}
        onClose={() => setShowPreexistingModal(false)}
        card={card}
        onSuccess={(updated) => setDetail(updated)}
      />

      <DecayInstallmentModal
        isOpen={Boolean(decayPlanTarget)}
        onClose={() => setDecayPlanTarget(null)}
        card={card}
        plan={decayPlanTarget}
        currency={cardCurrency}
        accounts={accounts}
        onSubmit={handleDecayPlan}
      />

      <RefundInstallmentModal
        isOpen={Boolean(refundPlanTarget)}
        onClose={() => setRefundPlanTarget(null)}
        card={card}
        cycles={cycles}
        plan={refundPlanTarget}
        currency={cardCurrency}
        accounts={accounts}
        onSubmit={handleRefundPlan}
      />
    </div>
  );
}
