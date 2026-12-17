'use client';

import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import { CreditCardStatementSummaryDto } from '@sistema-contable/shared';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import { formatCardDateShort, getStatementStatusBadgeMeta } from './credit-card-ui';

export interface StatementCompactBarProps {
  statement: CreditCardStatementSummaryDto;
  currency: CurrencyInfo;
  defaultExpanded?: boolean;
}

export function StatementCompactBar({
  statement,
  currency,
  defaultExpanded = false,
}: StatementCompactBarProps) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const statusMeta = getStatementStatusBadgeMeta(statement.derivedStatus);
  const comprasPlusCargos = statement.netPurchasesAndInstallments + statement.financialCharges;

  return (
    <div className="rounded-xl border border-border bg-card shadow-xs overflow-hidden">
      <div className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Total del extracto · {statement.label}
            </span>
            <span
              className={cn(
                'inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border',
                statusMeta.badgeClass,
              )}
            >
              {statusMeta.label}
            </span>
          </div>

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

          <p className="text-xs text-muted-foreground tabular-nums">
            Cierre {formatCardDateShort(statement.closingDate)} · Vence{' '}
            {formatCardDateShort(statement.dueDate)}
            {statement.minimumPayment !== null && (
              <> · Pago mín. {formatCurrency(statement.minimumPayment, currency)}</>
            )}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-3 sm:gap-6 border-t lg:border-t-0 lg:border-l border-border pt-3 lg:pt-0 lg:pl-6">
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground truncate">Compras + cargos</div>
            <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
              {formatCurrency(comprasPlusCargos, currency)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground truncate">Cuotas por vencer</div>
            <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
              {formatCurrency(statement.futureInstallments, currency)}
            </div>
          </div>
          <div className="min-w-0">
            <div className="text-xs text-muted-foreground truncate">Deuda total</div>
            <div className="text-sm font-bold tracking-tight tabular-nums text-foreground">
              {formatCurrency(statement.totalDebt, currency)}
            </div>
          </div>
        </div>

        <div className="shrink-0">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 text-xs font-semibold transition w-full sm:w-auto cursor-pointer"
          >
            <span>{expanded ? 'Ocultar desglose' : 'Ver desglose'}</span>
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div
          data-testid="statement-breakdown-panel"
          className="border-t border-border bg-muted/30 p-4 sm:p-5 space-y-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-2 text-xs">
            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">Saldo cierre anterior</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {formatCurrency(statement.previousClosingBalance, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">(-) Pagos realizados (Caja / Banco)</span>
              <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 text-right">
                {formatCurrency(statement.paymentsRealized, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1 border-t border-border/60">
              <span className="font-semibold text-foreground">(=) Saldo financiado</span>
              <span className="font-bold tabular-nums text-foreground text-right">
                {formatCurrency(statement.financedBalance, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">(+) Compras y cuotas del mes</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {formatCurrency(statement.purchasesAndInstallmentsGross, currency)}
              </span>
            </div>

            {statement.refundsAndCredits !== 0 && (
              <div className="flex items-center justify-between py-1">
                <span className="text-muted-foreground">
                  (-) Reintegros y devoluciones (sin caja)
                </span>
                <span className="font-semibold tabular-nums text-foreground text-right">
                  {formatCurrency(statement.refundsAndCredits, currency)}
                </span>
              </div>
            )}

            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">(+) Cargos financieros</span>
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
              <span className="font-semibold text-foreground">(=) Total del extracto</span>
              <span className="font-bold tabular-nums text-foreground text-right">
                {formatCurrency(statement.totalStatement, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1">
              <span className="text-muted-foreground">(+) Cuotas por vencer</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {formatCurrency(statement.futureInstallments, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between py-1 border-t border-border">
              <span className="font-bold text-foreground">(=) Deuda total</span>
              <span className="font-bold tracking-tight tabular-nums text-foreground text-right">
                {formatCurrency(statement.totalDebt, currency)}
              </span>
            </div>
          </div>

          {statement.unpostedInstallmentInterest > 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
              <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <span>
                Incluye{' '}
                <strong className="text-foreground tabular-nums">
                  {formatCurrency(statement.unpostedInstallmentInterest, currency)}
                </strong>{' '}
                de intereses estimados de cuotas aún no asentados en el Balance General (se asientan
                al cerrar el extracto).
              </span>
            </div>
          )}

          {statement.deferredMovedOutAmount !== 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
              <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" />
              <span>
                Hay movimientos de borde por{' '}
                <strong className="text-foreground tabular-nums">
                  {formatCurrency(statement.deferredMovedOutAmount, currency)}
                </strong>{' '}
                pasados al próximo ciclo; siguen reflejados en tu Balance General con su fecha
                original.
              </span>
            </div>
          )}

          <p className="text-xs text-muted-foreground">
            El cierre de extracto valida tus cargos reales contra el banco y nunca bloquea ni hace
            irreversible el uso diario.
          </p>
        </div>
      )}
    </div>
  );
}
