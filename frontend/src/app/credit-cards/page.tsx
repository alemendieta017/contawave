'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Banknote,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  CreditCard,
  Plus,
  RotateCcw,
  ShoppingBag,
} from 'lucide-react';
import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardListItemDto,
  CreditCardsPortfolioKpisDto,
} from '@sistema-contable/shared';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import { KpiCard } from '../../components/ui/KpiCard';
import { CurrencyItem, NewCreditCardModal } from '../../components/credit-cards/NewCreditCardModal';
import { RecordCardPaymentModal } from '../../components/credit-cards/RecordCardPaymentModal';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  formatCardDateShort,
  getStatementPrimaryCtaLabel,
  getStatementStatusBadgeMeta,
} from '../../components/credit-cards/credit-card-ui';

const DEFAULT_KPIS: CreditCardsPortfolioKpisDto = {
  totalDebtBase: 0,
  totalAvailableCreditBase: null,
  totalCreditLimitBase: null,
  utilizationPct: null,
  activeCardsCount: 0,
  archivedCardsCount: 0,
  totalPendingCloseCount: 0,
  nextDue: null,
};

function CreditCardsSkeleton() {
  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6 animate-pulse">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="h-7 w-56 rounded-lg bg-muted" />
          <div className="h-4 w-80 max-w-full rounded-lg bg-muted" />
        </div>
        <div className="flex gap-2">
          <div className="h-11 w-36 rounded-lg bg-muted" />
          <div className="h-11 w-36 rounded-lg bg-muted" />
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[0, 1, 2].map((idx) => (
          <div key={idx} className="h-28 rounded-xl bg-muted border border-border" />
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="h-52 rounded-xl bg-muted border border-border" />
        <div className="h-52 rounded-xl bg-muted border border-border" />
      </div>
    </div>
  );
}

export default function CreditCardsPage() {
  const router = useRouter();
  const [cards, setCards] = useState<CreditCardListItemDto[]>([]);
  const [archivedCards, setArchivedCards] = useState<CreditCardListItemDto[]>([]);
  const [kpis, setKpis] = useState<CreditCardsPortfolioKpisDto>(DEFAULT_KPIS);
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [currencies, setCurrencies] = useState<CurrencyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [payCardTarget, setPayCardTarget] = useState<CreditCardListItemDto | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [reactivatingId, setReactivatingId] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      setError('');
      const [ccRes, accRes, curRes] = await Promise.all([
        api.creditCards.list(),
        api.accounts.summary(),
        api.currencies.list(),
      ]);
      setCards(ccRes?.cards || []);
      setArchivedCards(ccRes?.archivedCards || []);
      setKpis(ccRes?.kpis || DEFAULT_KPIS);
      setAccounts(Array.isArray(accRes) ? accRes : accRes?.accounts || []);
      setCurrencies(Array.isArray(curRes) ? curRes : []);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudieron cargar las tarjetas de crédito.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const baseCurrency = useMemo<CurrencyInfo>(() => {
    const found = currencies.find((c) => c.isBase) || currencies[0];
    return found
      ? { code: found.code, symbol: found.symbol, decimalPlaces: found.decimalPlaces }
      : { code: 'PYG', symbol: '₲', decimalPlaces: 0 };
  }, [currencies]);

  const handleReactivate = async (cardId: string) => {
    setReactivatingId(cardId);
    try {
      await api.creditCards.reactivate(cardId);
      await loadData();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudo reactivar la tarjeta.'));
    } finally {
      setReactivatingId(null);
    }
  };

  if (loading) {
    return <CreditCardsSkeleton />;
  }

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Tarjetas de Crédito
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Sigue tus consumos, cuotas y próximos vencimientos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/transactions/new?mode=quick&type=EXPENSE"
            className={cn(CC_BTN_SECONDARY, 'px-4 py-2.5 text-sm')}
          >
            <ShoppingBag className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>Registrar compra</span>
          </Link>

          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className={cn(CC_BTN_PRIMARY, 'px-5 py-2.5 text-sm')}
          >
            <Plus className="w-4 h-4" />
            <span>Nueva tarjeta</span>
          </button>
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

      {/* 3 Portfolio KPIs */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <KpiCard
          variant="hero"
          label="Deuda Total"
          value={formatCurrency(kpis.totalDebtBase, baseCurrency)}
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          icon={<CreditCard className="w-5 h-5 text-white/80" />}
          footer={
            <p className="text-xs text-white/85">
              {kpis.activeCardsCount}{' '}
              {kpis.activeCardsCount === 1 ? 'tarjeta activa' : 'tarjetas activas'}
            </p>
          }
        />

        <KpiCard
          label="Línea Disponible"
          value={
            kpis.totalAvailableCreditBase !== null
              ? formatCurrency(kpis.totalAvailableCreditBase, baseCurrency)
              : 'Sin límite'
          }
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          icon={<Banknote className="w-5 h-5 text-muted-foreground" />}
          footer={
            kpis.utilizationPct !== null ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                  <span>{kpis.utilizationPct}% usado</span>
                  {kpis.totalCreditLimitBase !== null && (
                    <span>de {formatCurrency(kpis.totalCreditLimitBase, baseCurrency)}</span>
                  )}
                </div>
                <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className={cn(
                      'h-full rounded-full transition-all',
                      kpis.utilizationPct >= 85
                        ? 'bg-rose-500'
                        : 'bg-indigo-600 dark:bg-indigo-500',
                    )}
                    style={{ width: `${Math.min(100, kpis.utilizationPct)}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Define una línea de crédito para ver tu disponibilidad
              </p>
            )
          }
        />

        <KpiCard
          label="Próximo Vencimiento"
          value={
            kpis.nextDue
              ? formatCurrency(kpis.nextDue.amount, {
                  code: kpis.nextDue.currencyCode,
                  symbol: kpis.nextDue.currencySymbol,
                  decimalPlaces: kpis.nextDue.decimalPlaces,
                })
              : 'Al día'
          }
          valueClassName="whitespace-normal break-words text-lg sm:text-xl xl:text-2xl"
          icon={<CalendarClock className="w-5 h-5 text-muted-foreground" />}
          badge={
            kpis.totalPendingCloseCount > 0 ? (
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                {kpis.totalPendingCloseCount}{' '}
                {kpis.totalPendingCloseCount === 1 ? 'extracto por cerrar' : 'extractos por cerrar'}
              </span>
            ) : undefined
          }
          footer={
            <p className="text-xs text-muted-foreground tabular-nums">
              {kpis.nextDue
                ? `${kpis.nextDue.creditCardName} · Vence ${formatCardDateShort(kpis.nextDue.dueDate)}`
                : 'Sin vencimientos pendientes'}
            </p>
          }
        />
      </div>

      {/* Cards Grid or Empty State */}
      {cards.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 sm:p-12 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center mx-auto">
            <CreditCard className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-lg font-semibold text-foreground">
              Registra tu primera tarjeta de crédito
            </h2>
            <p className="text-sm text-muted-foreground">
              Lleva el control de tus compras, cuotas, cierres de extracto y vencimientos desde un
              solo lugar.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowNewModal(true)}
            className={cn(CC_BTN_PRIMARY, 'px-5 py-2.5 text-sm')}
          >
            <Plus className="w-4 h-4" />
            <span>Nueva tarjeta</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {cards.map((card) => {
            const cardCurrency: CurrencyInfo = {
              code: card.currencyCode,
              symbol: card.currencySymbol,
              decimalPlaces: card.decimalPlaces,
            };
            const st = card.activeStatement;
            const statusMeta = getStatementStatusBadgeMeta(st.derivedStatus);
            const primaryCta = getStatementPrimaryCtaLabel(
              st.derivedStatus,
              card.pendingCloseCount,
            );

            return (
              <div
                key={card.id}
                role="button"
                tabIndex={0}
                onClick={() => router.push(`/credit-cards/${card.id}`)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    router.push(`/credit-cards/${card.id}`);
                  }
                }}
                className="rounded-xl border border-border bg-card p-5 shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700/70 hover:shadow-md transition text-left cursor-pointer space-y-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {/* Card Header */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-base font-semibold text-foreground truncate">
                          {card.name}
                        </h2>
                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-muted text-muted-foreground shrink-0">
                          {card.currencyCode}
                        </span>
                        {card.totalDebt < -CREDIT_CARD_BALANCE_TOLERANCE && (
                          <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800 shrink-0">
                            Saldo a favor
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
                        {(() => {
                          if (card.nextPaymentDue === undefined) {
                            return `Extracto ${st.label} · Vence ${formatCardDateShort(st.dueDate)}`;
                          }
                          if (!card.nextPaymentDue) {
                            return `Al día · Próximo cierre ${formatCardDateShort(st.closingDate)}`;
                          }
                          if (card.nextPaymentDue.period !== st.period) {
                            return `Vence ${formatCardDateShort(card.nextPaymentDue.dueDate)} · ${formatCurrency(card.nextPaymentDue.amount, cardCurrency)} por pagar`;
                          }
                          return `Extracto ${st.label} · Vence ${formatCardDateShort(card.nextPaymentDue.dueDate)}`;
                        })()}
                      </p>
                    </div>
                  </div>

                  <span
                    className={cn(
                      'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border shrink-0',
                      statusMeta.badgeClass,
                    )}
                  >
                    {card.pendingCloseCount >= 2 && st.derivedStatus === 'PENDING_CLOSE'
                      ? `${card.pendingCloseCount} por cerrar`
                      : statusMeta.label}
                  </span>
                </div>

                {/* Clean Metrics Row (no nested bordered box) */}
                <div className="border-t border-border/60 pt-3.5 space-y-3">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="min-w-0">
                      <div className="text-xs text-muted-foreground truncate">Total extracto</div>
                      <div className="text-sm sm:text-base font-bold tracking-tight tabular-nums text-foreground mt-0.5">
                        {formatCurrency(st.totalStatement, cardCurrency)}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs text-muted-foreground truncate">Disponible</div>
                      <div className="text-sm sm:text-base font-bold tracking-tight tabular-nums text-foreground mt-0.5">
                        {card.availableCredit !== null
                          ? formatCurrency(card.availableCredit, cardCurrency)
                          : '—'}
                      </div>
                    </div>
                    <div className="min-w-0 text-right">
                      <div className="text-xs text-muted-foreground truncate">Deuda total</div>
                      <div className="text-sm sm:text-base font-bold tracking-tight tabular-nums text-foreground mt-0.5">
                        {formatCurrency(card.totalDebt, cardCurrency)}
                      </div>
                    </div>
                  </div>

                  {card.utilizationPct !== null && card.creditLimit !== null && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                        <span>{card.utilizationPct}% de línea usada</span>
                        <span>Límite {formatCurrency(card.creditLimit, cardCurrency)}</span>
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
                  )}
                </div>

                {/* Footer actions */}
                <div
                  className="border-t border-border/60 pt-3 flex flex-wrap items-center justify-between gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setPayCardTarget(card)}
                      className={CC_BTN_TONAL}
                    >
                      Pagar
                    </button>

                    <Link
                      href={`/credit-cards/${card.id}/statements/${st.period}`}
                      className={CC_BTN_SECONDARY}
                    >
                      {primaryCta}
                    </Link>
                  </div>

                  <Link
                    href={`/credit-cards/${card.id}`}
                    className="inline-flex items-center gap-1 min-h-11 px-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-lg"
                  >
                    <span>Ver detalle</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Archived cards section */}
      {archivedCards.length > 0 && (
        <div className="rounded-xl border border-border bg-card overflow-hidden">
          <button
            type="button"
            onClick={() => setShowArchived((prev) => !prev)}
            className="w-full min-h-11 px-4 py-3 flex items-center justify-between text-xs font-semibold text-muted-foreground hover:bg-muted/40 transition cursor-pointer"
          >
            <span>Tarjetas archivadas ({archivedCards.length})</span>
            {showArchived ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showArchived && (
            <div className="border-t border-border divide-y divide-border">
              {archivedCards.map((card) => (
                <div
                  key={card.id}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">{card.name}</span>
                      <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-muted text-muted-foreground">
                        {card.currencyCode}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Historial disponible en{' '}
                      <Link
                        href="/transactions"
                        className="text-indigo-600 dark:text-indigo-400 hover:underline font-medium"
                      >
                        Libro Diario
                      </Link>
                      .
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <Link href={`/credit-cards/${card.id}`} className={CC_BTN_SECONDARY}>
                      Ver detalle
                    </Link>
                    <button
                      type="button"
                      disabled={reactivatingId === card.id}
                      onClick={() => handleReactivate(card.id)}
                      className={CC_BTN_TONAL}
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reactivar</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <NewCreditCardModal
        isOpen={showNewModal}
        onClose={() => setShowNewModal(false)}
        onCreated={() => void loadData()}
        accounts={accounts}
        currencies={currencies}
      />

      {payCardTarget && (
        <RecordCardPaymentModal
          isOpen={Boolean(payCardTarget)}
          onClose={() => setPayCardTarget(null)}
          card={payCardTarget}
          accounts={accounts}
          onSuccess={() => void loadData()}
        />
      )}
    </div>
  );
}
