'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import { CreditCardStatementSummaryDto } from '@sistema-contable/shared';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import {
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  formatCardDateDayMonth,
  formatCardDateShort,
  getStatementStatusBadgeMeta,
} from './credit-card-ui';

export interface StatementCompactBarProps {
  statement: CreditCardStatementSummaryDto;
  currency: CurrencyInfo;
  defaultExpanded?: boolean;
  cycles?: CreditCardStatementSummaryDto[];
  onCycleChange?: (period: string) => void;
  actionHref?: string;
  actionLabel?: string;
  onEditOpenDates?: () => void;
}

export function StatementCompactBar({
  statement,
  currency,
  defaultExpanded = false,
  cycles,
  onCycleChange,
  actionHref,
  actionLabel,
  onEditOpenDates,
}: StatementCompactBarProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const statusMeta = getStatementStatusBadgeMeta(statement.derivedStatus);
  const chargesAndAdjustments = statement.financialCharges + statement.balanceAdjustment;
  const isClosed =
    statement.derivedStatus === 'CLOSED' || statement.derivedStatus === 'CLOSED_BY_CATCHUP';

  return (
    <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
      {/* Integrated Cycle Header */}
      <div className="px-4 sm:px-5 py-3.5 border-b border-border/70 bg-muted/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          {cycles && cycles.length > 0 && onCycleChange ? (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <label
                htmlFor="cycleSelect"
                className="text-xs font-semibold text-muted-foreground shrink-0"
              >
                Extracto
              </label>
              <select
                id="cycleSelect"
                value={statement.period}
                onChange={(e) => onCycleChange(e.target.value)}
                className="w-full sm:w-80 min-h-11 sm:min-h-9 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {cycles.map((c, idx) => {
                  const prevClose = idx > 0 ? cycles[idx - 1].closingDate : null;
                  const rangeLabel = prevClose
                    ? `${formatCardDateDayMonth(prevClose)} – ${formatCardDateDayMonth(c.closingDate)}`
                    : `hasta ${formatCardDateDayMonth(c.closingDate)}`;
                  const meta = getStatementStatusBadgeMeta(c.derivedStatus);
                  return (
                    <option key={c.period} value={c.period}>
                      {c.label} ({rangeLabel}) · {meta.shortLabel}
                    </option>
                  );
                })}
              </select>
            </div>
          ) : (
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Extracto · {statement.label}
            </span>
          )}

          <span
            className={cn(
              'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border shrink-0',
              statusMeta.badgeClass,
            )}
          >
            {statusMeta.label}
          </span>
        </div>

        {actionHref && actionLabel && (
          <Link
            href={actionHref}
            className={cn(isClosed ? CC_BTN_SECONDARY : CC_BTN_TONAL, 'sm:min-h-9 shrink-0')}
          >
            {actionLabel}
          </Link>
        )}
      </div>

      {/* Main Statement Metrics */}
      <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="text-xs font-medium text-muted-foreground">Total del extracto</div>
          <div
            data-testid="statement-total-value"
            className={cn(
              'text-2xl sm:text-3xl font-bold tracking-tight tabular-nums',
              statement.totalStatement < 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-foreground',
            )}
          >
            {formatCurrency(statement.totalStatement, currency)}
          </div>

          <p className="text-xs text-muted-foreground tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-1">
            <span>
              Cierre {formatCardDateShort(statement.closingDate)} · Vence{' '}
              {formatCardDateShort(statement.dueDate)}
              {statement.minimumPayment !== null && (
                <> · Pago mín. {formatCurrency(statement.minimumPayment, currency)}</>
              )}
            </span>
            {statement.derivedStatus === 'OPEN' && onEditOpenDates && (
              <button
                type="button"
                onClick={onEditOpenDates}
                className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                Editar fechas
              </button>
            )}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 sm:gap-6 border-t lg:border-t-0 lg:border-l border-border/70 pt-3 lg:pt-0 lg:pl-6">
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground truncate">Compras y cuotas</div>
            <div className="text-sm font-bold tracking-tight tabular-nums text-foreground mt-0.5">
              {formatCurrency(statement.purchasesAndInstallmentsGross, currency)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground truncate">Pagos realizados</div>
            <div
              className={cn(
                'text-sm font-bold tracking-tight tabular-nums mt-0.5',
                statement.paymentsRealized < 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-foreground',
              )}
            >
              {formatCurrency(statement.paymentsRealized, currency)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground truncate">Cargos e intereses</div>
            <div className="text-sm font-bold tracking-tight tabular-nums text-foreground mt-0.5">
              {formatCurrency(chargesAndAdjustments, currency)}
            </div>
          </div>
        </div>

        <div className="shrink-0">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className={cn(CC_BTN_SECONDARY, 'w-full sm:w-auto')}
          >
            <span>{expanded ? 'Ocultar desglose' : 'Ver desglose'}</span>
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div
          data-testid="statement-breakdown-panel"
          className="border-t border-border/70 bg-muted/20 p-4 sm:p-5 space-y-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 text-xs">
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Saldo cierre anterior</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {formatCurrency(statement.previousClosingBalance, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Pagos realizados</span>
              <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 text-right">
                {formatCurrency(statement.paymentsRealized, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1 border-t border-border/60">
              <span className="font-semibold text-foreground">Saldo financiado</span>
              <span className="font-bold tabular-nums text-foreground text-right">
                {formatCurrency(statement.financedBalance, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Compras y cuotas del mes</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {formatCurrency(statement.purchasesAndInstallmentsGross, currency)}
              </span>
            </div>

            {statement.refundsAndCredits !== 0 && (
              <div className="flex items-center justify-between py-1">
                <span className="text-muted-foreground">Reintegros y devoluciones</span>
                <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 text-right">
                  {formatCurrency(statement.refundsAndCredits, currency)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Cargos e intereses</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {formatCurrency(statement.financialCharges, currency)}
              </span>
            </div>

            {statement.balanceAdjustment !== 0 && (
              <div className="flex items-center justify-between py-1">
                <span className="text-muted-foreground">Ajuste de saldo</span>
                <span className="font-semibold tabular-nums text-foreground text-right">
                  {formatCurrency(statement.balanceAdjustment, currency)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between py-1 border-t border-border/60">
              <span className="font-semibold text-foreground">Total del extracto</span>
              <span className="font-bold tabular-nums text-foreground text-right">
                {formatCurrency(statement.totalStatement, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Cuotas por vencer</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {formatCurrency(statement.futureInstallments, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1 border-t border-border">
              <span className="font-bold text-foreground">Deuda total</span>
              <span className="font-bold tracking-tight tabular-nums text-foreground text-right">
                {formatCurrency(statement.totalDebt, currency)}
              </span>
            </div>
          </div>

          {statement.unpostedInstallmentInterest > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-card px-3 py-2 text-xs text-muted-foreground">
              <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <span>
                Incluye{' '}
                <strong className="text-foreground tabular-nums">
                  {formatCurrency(statement.unpostedInstallmentInterest, currency)}
                </strong>{' '}
                de intereses estimados de cuotas que se confirman al cerrar el extracto.
              </span>
            </div>
          )}

          {statement.deferredMovedOutAmount !== 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-border/70 bg-card px-3 py-2 text-xs text-muted-foreground">
              <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <span>
                Movimientos por{' '}
                <strong className="text-foreground tabular-nums">
                  {formatCurrency(statement.deferredMovedOutAmount, currency)}
                </strong>{' '}
                fueron pasados al próximo extracto manteniendo su fecha original.
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
