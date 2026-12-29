'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, CalendarPlus, Plus } from 'lucide-react';
import {
  CreditCardInstallmentPlanDto,
  CreditCardListItemDto,
  formatStatementPeriodLabel,
} from '@sistema-contable/shared';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import {
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  formatCardDateShort,
  getInstallmentPlanStatusBadgeMeta,
} from './credit-card-ui';

export interface InstallmentPlansTabProps {
  card: CreditCardListItemDto;
  plans: CreditCardInstallmentPlanDto[];
  currency: CurrencyInfo;
  onOpenPreexistingWizard: () => void;
  onOpenNewPurchaseWizard: () => void;
}

export function InstallmentPlansTab({
  card,
  plans,
  currency,
  onOpenPreexistingWizard,
  onOpenNewPurchaseWizard,
}: InstallmentPlansTabProps) {
  const openingRemaining = card.openingBalanceRemaining ?? 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Compras en cuotas</h2>
          <p className="text-xs text-muted-foreground">
            Cada cuota entra automáticamente en su extracto correspondiente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={onOpenPreexistingWizard} className={CC_BTN_SECONDARY}>
            <CalendarPlus className="w-4 h-4 text-muted-foreground" />
            <span>Cuotas ya existentes</span>
          </button>

          <button type="button" onClick={onOpenNewPurchaseWizard} className={CC_BTN_TONAL}>
            <Plus className="w-4 h-4" />
            <span>Nueva compra en cuotas</span>
          </button>
        </div>
      </div>

      {plans.length === 0 ? (
        <div className="rounded-xl border border-border bg-card p-8 text-center space-y-1.5">
          <p className="text-sm font-semibold text-foreground">
            Sin compras en cuotas registradas.
          </p>
          {openingRemaining > 0 && card.totalDebt > 0 && (
            <p className="text-xs text-muted-foreground tabular-nums">
              Tienes {formatCurrency(openingRemaining, currency)} de saldo inicial sin detallar.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {plans.map((plan) => {
            const statusMeta = getInstallmentPlanStatusBadgeMeta(plan.status);
            const totalScheduled = plan.installments.filter((i) => i.status === 'SCHEDULED').length;
            const progressPct =
              totalScheduled > 0
                ? Math.min(100, Math.round((plan.billedInstallmentsCount / totalScheduled) * 100))
                : 100;

            return (
              <Link
                key={plan.id}
                href={`/credit-cards/${card.id}/installments/${plan.id}`}
                className="block rounded-xl border border-border bg-card shadow-xs hover:border-indigo-300 dark:hover:border-indigo-700/70 hover:shadow-md transition p-4 sm:p-5 space-y-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold text-foreground">
                        {plan.description}
                      </h3>
                      <span
                        className={cn(
                          'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border',
                          statusMeta.badgeClass,
                        )}
                      >
                        {statusMeta.label}
                      </span>
                      {plan.isPreexisting && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-muted/70 text-muted-foreground border border-border/70">
                          Existente
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {formatCardDateShort(plan.purchaseDate)} · {plan.categoryAccountName} ·{' '}
                      {plan.installmentsCount} {plan.installmentsCount === 1 ? 'cuota' : 'cuotas'}
                      {plan.withInterest ? ' · Con interés' : ' · Sin interés'}
                    </p>
                  </div>

                  <div className="text-left sm:text-right shrink-0">
                    <div className="text-xs text-muted-foreground">Capital original</div>
                    <div className="text-lg font-bold tracking-tight tabular-nums text-foreground">
                      {formatCurrency(plan.totalCapital, currency)}
                    </div>
                    {plan.futureCapital > 0 && (
                      <div className="text-xs text-muted-foreground tabular-nums">
                        Por vencer: {formatCurrency(plan.futureCapital, currency)}
                      </div>
                    )}
                  </div>
                </div>

                {plan.status === 'ACTIVE' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                      <span>
                        {plan.billedInstallmentsCount} de {totalScheduled} cuotas facturadas
                      </span>
                      <span>
                        {plan.nextInstallmentPeriod
                          ? `Próxima: #${plan.nextInstallmentNumber} (${formatStatementPeriodLabel(plan.nextInstallmentPeriod)})`
                          : 'Todas facturadas'}
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500 transition-all"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-end pt-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 gap-1">
                  <span>Ver y editar cuotas</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
