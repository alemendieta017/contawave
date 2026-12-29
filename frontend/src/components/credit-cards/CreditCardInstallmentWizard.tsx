'use client';

import React, { useMemo, useState } from 'react';
import {
  AccountType,
  addMonthsToPeriod,
  buildCreditCardInstallmentSchedule,
  computeCycleDatesForPeriod,
  CreditCardInstallmentBaseInput,
  CreditCardInstallmentExtraKnowledge,
  CreditCardInstallmentRowInput,
  formatStatementPeriodLabel,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { ArrowLeft, ArrowRight, ArrowLeftRight, Calendar, RotateCcw } from 'lucide-react';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { MoneyInput } from '../ui/MoneyInput';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  CC_CHIP_ACTIVE,
  CC_CHIP_INACTIVE,
  CC_INPUT_CLASS,
  formatCardDateDayMonth,
} from './credit-card-ui';

export interface CreditCardInstallmentWizardResult {
  description: string;
  startInstallmentNumber: number;
  installmentsCount: number;
  firstStatementPeriod: string;
  withInterest: boolean;
  categoryAccountId?: string | null;
  totalCapital: number;
  installments: CreditCardInstallmentRowInput[];
  wizardMeta?: {
    baseInput: CreditCardInstallmentBaseInput;
    extraKnowledge: CreditCardInstallmentExtraKnowledge;
    annualRate: number;
    installmentAmount: number;
    capitalAmount: number;
    manuallyEdited: boolean;
  };
}

export interface CreditCardInstallmentWizardProps {
  mode: 'PREEXISTING' | 'NEW_PURCHASE';
  currency: CurrencyInfo;
  defaultClosingDay: number;
  defaultDueDay: number;
  openCyclePeriod: string;
  closedOpeningStatement?: {
    period: string;
    closingDate: string;
    dueDate: string;
  } | null;
  accounts?: AccountOption[];
  initialValue?: {
    description?: string;
    remainingCount?: number;
    startInstallmentNumber?: number;
    firstStatementPeriod?: string;
    withInterest?: boolean;
    baseInput?: CreditCardInstallmentBaseInput;
    extraKnowledge?: CreditCardInstallmentExtraKnowledge;
    annualRate?: number;
    installmentAmount?: number;
    capitalAmount?: number;
    editedRows?: CreditCardInstallmentRowInput[];
    categoryAccountId?: string | null;
  };
  submitLabel?: string;
  onCancel: () => void;
  onConfirm: (result: CreditCardInstallmentWizardResult) => void | Promise<void>;
  submitting?: boolean;
}

function getBaseAmountLabel(
  baseInput: CreditCardInstallmentBaseInput,
  isPreexisting: boolean,
): string {
  if (baseInput === 'PMT') return 'Valor de cada cuota';
  return isPreexisting ? 'Capital pendiente' : 'Monto de la compra';
}

function validateInterestFields(params: {
  baseInput: CreditCardInstallmentBaseInput;
  extraKnowledge: CreditCardInstallmentExtraKnowledge;
  annualRateStr: string;
  capitalStr: string;
  pmtStr: string;
}): string | null {
  const { baseInput, extraKnowledge, annualRateStr, capitalStr, pmtStr } = params;
  if (
    extraKnowledge === 'RATE' &&
    (annualRateStr.trim() === '' ||
      Number.isNaN(Number(annualRateStr)) ||
      Number(annualRateStr) < 0)
  ) {
    return 'Ingresá una tasa anual válida (0 o mayor).';
  }
  if (
    baseInput === 'PMT' &&
    extraKnowledge === 'CAPITAL' &&
    (!Number(capitalStr) || Number(capitalStr) <= 0)
  ) {
    return 'Ingresá el capital pendiente.';
  }
  if (
    baseInput === 'CAPITAL' &&
    extraKnowledge === 'PMT' &&
    (!Number(pmtStr) || Number(pmtStr) <= 0)
  ) {
    return 'Ingresá el valor de cuota aprox.';
  }
  return null;
}

function validateWizardStep1(params: {
  description: string;
  isPreexisting: boolean;
  remainingCount: number;
  accountsCount: number;
  categoryAccountId: string;
  baseInput: CreditCardInstallmentBaseInput;
  pmtStr: string;
  capitalStr: string;
  hasInterest: boolean;
  extraKnowledge: CreditCardInstallmentExtraKnowledge;
  annualRateStr: string;
  totalCapital: number;
  hasZeroPrincipal: boolean;
}): string | null {
  if (!params.description.trim()) {
    return 'Contanos brevemente qué compraste.';
  }
  if (!params.isPreexisting && params.remainingCount < 2) {
    return 'Una compra nueva en cuotas debe tener al menos 2 cuotas.';
  }
  if (!params.isPreexisting && params.accountsCount > 0 && !params.categoryAccountId) {
    return 'Selecciona la categoría de gasto.';
  }
  if (params.baseInput === 'PMT' && (!Number(params.pmtStr) || Number(params.pmtStr) <= 0)) {
    return 'Ingresa el valor de cada cuota.';
  }
  if (
    params.baseInput === 'CAPITAL' &&
    (!Number(params.capitalStr) || Number(params.capitalStr) <= 0)
  ) {
    return params.isPreexisting
      ? 'Ingresa el capital pendiente.'
      : 'Ingresa el monto total de la compra.';
  }
  if (params.hasInterest) {
    const interestError = validateInterestFields(params);
    if (interestError) return interestError;
  }
  if (params.totalCapital <= 0 || params.hasZeroPrincipal) {
    return 'Revisa los valores: el capital de cada cuota debe ser mayor a 0.';
  }
  return null;
}

interface WizardInterestSectionProps {
  baseInput: CreditCardInstallmentBaseInput;
  extraKnowledge: CreditCardInstallmentExtraKnowledge;
  onChangeExtraKnowledge: (next: CreditCardInstallmentExtraKnowledge) => void;
  annualRateStr: string;
  onChangeAnnualRate: (val: string) => void;
  capitalStr: string;
  onChangeCapital: (val: string) => void;
  pmtStr: string;
  onChangePmt: (val: string) => void;
  decimals: number;
  isPmtTooLow: boolean;
}

function WizardInterestSection({
  baseInput,
  extraKnowledge,
  onChangeExtraKnowledge,
  annualRateStr,
  onChangeAnnualRate,
  capitalStr,
  onChangeCapital,
  pmtStr,
  onChangePmt,
  decimals,
  isPmtTooLow,
}: WizardInterestSectionProps) {
  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3.5">
      <span className="block text-xs font-semibold text-foreground">
        ¿Qué dato adicional ves en tu banco?
      </span>
      <div className="flex flex-wrap gap-1.5">
        {baseInput === 'PMT' ? (
          <>
            <button
              type="button"
              onClick={() => onChangeExtraKnowledge('RATE')}
              className={cn(
                'min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer',
                extraKnowledge === 'RATE' ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
              )}
            >
              Tasa anual aprox. (%)
            </button>
            <button
              type="button"
              onClick={() => onChangeExtraKnowledge('CAPITAL')}
              className={cn(
                'min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer',
                extraKnowledge === 'CAPITAL' ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
              )}
            >
              Capital pendiente
            </button>
            <button
              type="button"
              onClick={() => onChangeExtraKnowledge('ONLY_PMT')}
              className={cn(
                'min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer',
                extraKnowledge === 'ONLY_PMT' ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
              )}
            >
              No lo tengo (solo la cuota)
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onChangeExtraKnowledge('PMT')}
              className={cn(
                'min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer',
                extraKnowledge === 'PMT' ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
              )}
            >
              Valor de cuota aprox.
            </button>
            <button
              type="button"
              onClick={() => onChangeExtraKnowledge('RATE')}
              className={cn(
                'min-h-9 px-3 py-1.5 rounded-full text-xs font-semibold border transition cursor-pointer',
                extraKnowledge === 'RATE' ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
              )}
            >
              Tasa anual aprox. (%)
            </button>
          </>
        )}
      </div>

      {extraKnowledge === 'RATE' && (
        <div className="space-y-1">
          <label htmlFor="wiz-rate" className="block text-xs font-medium text-foreground">
            Tasa anual aprox. (%)
          </label>
          <input
            id="wiz-rate"
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            value={annualRateStr}
            onChange={(e) => onChangeAnnualRate(e.target.value)}
            placeholder="Ej. 24"
            className={cn(CC_INPUT_CLASS, 'bg-card sm:w-40 tabular-nums')}
          />
        </div>
      )}

      {baseInput === 'PMT' && extraKnowledge === 'CAPITAL' && (
        <div className="space-y-1">
          <label htmlFor="wiz-extra-cap" className="block text-xs font-medium text-foreground">
            Capital pendiente
          </label>
          <MoneyInput
            id="wiz-extra-cap"
            decimalPlaces={decimals}
            value={capitalStr}
            onValueChange={onChangeCapital}
            placeholder={decimals === 0 ? '0' : '0,00'}
            className={cn(CC_INPUT_CLASS, 'bg-card font-semibold')}
          />
        </div>
      )}

      {baseInput === 'CAPITAL' && extraKnowledge === 'PMT' && (
        <div className="space-y-1">
          <label htmlFor="wiz-extra-pmt" className="block text-xs font-medium text-foreground">
            Valor de cuota aprox.
          </label>
          <MoneyInput
            id="wiz-extra-pmt"
            decimalPlaces={decimals}
            value={pmtStr}
            onValueChange={onChangePmt}
            placeholder={decimals === 0 ? '0' : '0,00'}
            className={cn(CC_INPUT_CLASS, 'bg-card font-semibold')}
          />
        </div>
      )}

      {isPmtTooLow && (
        <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
          El total de cuotas es menor al capital ingresado; se proyectará con 0% de interés.
        </p>
      )}
    </div>
  );
}

interface WizardPeriodSelectorProps {
  isPreexisting: boolean;
  closedOpeningStatement: CreditCardInstallmentWizardProps['closedOpeningStatement'];
  openCyclePeriod: string;
  openCycleDueDate: string;
  firstStatementPeriod: string;
  onChangePeriod: (period: string) => void;
  showOtherMonths: boolean;
  onToggleOtherMonths: () => void;
  periodOptions: Array<{ period: string; label: string }>;
  remainingCount: number;
  firstPaymentMonth: string;
  lastPaymentMonth: string;
}

function WizardPeriodSelector({
  isPreexisting,
  closedOpeningStatement,
  openCyclePeriod,
  openCycleDueDate,
  firstStatementPeriod,
  onChangePeriod,
  showOtherMonths,
  onToggleOtherMonths,
  periodOptions,
  remainingCount,
  firstPaymentMonth,
  lastPaymentMonth,
}: WizardPeriodSelectorProps) {
  return (
    <div className="space-y-2">
      <label htmlFor="wiz-first-period" className="block text-xs font-semibold text-foreground">
        {isPreexisting ? '¿Cuándo pagás la próxima cuota?' : 'Primera cuota en'}
      </label>

      {closedOpeningStatement && isPreexisting ? (
        <div className="space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onChangePeriod(closedOpeningStatement.period)}
              className={cn(
                'min-h-11 p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2',
                firstStatementPeriod === closedOpeningStatement.period
                  ? CC_CHIP_ACTIVE
                  : CC_CHIP_INACTIVE,
              )}
            >
              <Calendar className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-semibold tabular-nums">
                  Vence {formatCardDateDayMonth(closedOpeningStatement.dueDate)}
                </div>
                <div className="text-xs opacity-80">
                  Extracto {formatStatementPeriodLabel(closedOpeningStatement.period)} (ya cerró)
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onChangePeriod(openCyclePeriod)}
              className={cn(
                'min-h-11 p-3 rounded-xl border text-left transition cursor-pointer flex items-start gap-2',
                firstStatementPeriod === openCyclePeriod ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
              )}
            >
              <Calendar className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="text-xs font-semibold tabular-nums">
                  Vence {formatCardDateDayMonth(openCycleDueDate)}
                </div>
                <div className="text-xs opacity-80">
                  Extracto {formatStatementPeriodLabel(openCyclePeriod)} (próximo cierre)
                </div>
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleOtherMonths}
            className="text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            {showOtherMonths ? 'Ocultar otros meses ▴' : 'Otro mes ▾'}
          </button>

          {showOtherMonths && (
            <select
              id="wiz-first-period"
              value={firstStatementPeriod}
              onChange={(e) => onChangePeriod(e.target.value)}
              className={CC_INPUT_CLASS}
            >
              {periodOptions.map((opt) => (
                <option key={opt.period} value={opt.period}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
        </div>
      ) : (
        <select
          id="wiz-first-period"
          value={firstStatementPeriod}
          onChange={(e) => onChangePeriod(e.target.value)}
          className={CC_INPUT_CLASS}
        >
          {periodOptions.map((opt) => (
            <option key={opt.period} value={opt.period}>
              {opt.label}
            </option>
          ))}
        </select>
      )}

      <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
        <Calendar className="w-3.5 h-3.5 shrink-0" />
        <span>
          Se proyectarán {remainingCount} {remainingCount === 1 ? 'pago' : 'pagos'}:{' '}
          {formatStatementPeriodLabel(firstPaymentMonth)}
          {remainingCount > 1 ? ` → ${formatStatementPeriodLabel(lastPaymentMonth)}` : ''}
        </span>
      </p>
    </div>
  );
}

interface WizardStep2PreviewProps {
  description: string;
  activeRows: CreditCardInstallmentRowInput[];
  totalInstallmentsCount: number;
  hasInterest: boolean;
  decimals: number;
  currency: CurrencyInfo;
  closedOpeningStatement: CreditCardInstallmentWizardProps['closedOpeningStatement'];
  defaultClosingDay: number;
  defaultDueDay: number;
  editedRows: CreditCardInstallmentRowInput[] | null;
  editedTotalCapital: number;
  editedTotalInterest: number;
  submitting: boolean;
  submitLabel: string;
  onResetAuto: () => void;
  onUpdateRowField: (
    idx: number,
    field: 'principalAmount' | 'interestAmount',
    value: number,
  ) => void;
  onBack: () => void;
  onConfirm: () => void;
}

function WizardStep2Preview({
  description,
  activeRows,
  totalInstallmentsCount,
  hasInterest,
  decimals,
  currency,
  closedOpeningStatement,
  defaultClosingDay,
  defaultDueDay,
  editedRows,
  editedTotalCapital,
  editedTotalInterest,
  submitting,
  submitLabel,
  onResetAuto,
  onUpdateRowField,
  onBack,
  onConfirm,
}: WizardStep2PreviewProps) {
  const getDueDate = (targetPeriod: string) => {
    if (closedOpeningStatement && targetPeriod === closedOpeningStatement.period) {
      return closedOpeningStatement.dueDate;
    }
    return computeCycleDatesForPeriod(targetPeriod, defaultClosingDay, defaultDueDay).dueDate;
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">{description}</h4>
          <p className="text-xs text-muted-foreground">
            Puedes ajustar cualquier cuota antes de confirmar.
          </p>
        </div>
        {editedRows && (
          <button
            type="button"
            onClick={onResetAuto}
            className={cn(CC_BTN_SECONDARY, 'sm:min-h-9')}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Recalcular automático</span>
          </button>
        )}
      </div>

      <div className="rounded-xl border border-border overflow-x-auto bg-card">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-border/70 bg-muted/40 text-muted-foreground font-semibold">
              <th className="py-2.5 px-3">Cuota</th>
              <th className="py-2.5 px-3">Extracto (Vence)</th>
              <th className="py-2.5 px-3 text-right">Capital</th>
              {hasInterest && <th className="py-2.5 px-3 text-right">Interés est.</th>}
              <th className="py-2.5 px-3 text-right">Total cuota</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/70">
            {activeRows.map((row, idx) => (
              <tr key={row.installmentNumber}>
                <td className="py-2 px-3 font-semibold tabular-nums whitespace-nowrap">
                  #{row.installmentNumber} / {totalInstallmentsCount}
                </td>
                <td className="py-2 px-3 whitespace-nowrap text-muted-foreground tabular-nums">
                  {formatStatementPeriodLabel(row.targetStatementPeriod)} (
                  {formatCardDateDayMonth(getDueDate(row.targetStatementPeriod))})
                </td>
                <td className="py-2 px-3 text-right">
                  <MoneyInput
                    aria-label={`Capital cuota ${row.installmentNumber}`}
                    decimalPlaces={decimals}
                    value={String(row.principalAmount)}
                    onValueChange={(raw) =>
                      onUpdateRowField(
                        idx,
                        'principalAmount',
                        roundCreditCardMoney(Math.max(0, Number(raw || 0)), decimals),
                      )
                    }
                    className="w-28 ml-auto min-h-9 rounded-lg border border-border bg-background px-2 text-right text-xs font-semibold tabular-nums"
                  />
                </td>
                {hasInterest && (
                  <td className="py-2 px-3 text-right">
                    <MoneyInput
                      aria-label={`Interés cuota ${row.installmentNumber}`}
                      decimalPlaces={decimals}
                      value={String(row.interestAmount)}
                      onValueChange={(raw) =>
                        onUpdateRowField(
                          idx,
                          'interestAmount',
                          roundCreditCardMoney(Math.max(0, Number(raw || 0)), decimals),
                        )
                      }
                      className="w-28 ml-auto min-h-9 rounded-lg border border-border bg-background px-2 text-right text-xs tabular-nums"
                    />
                  </td>
                )}
                <td className="py-2 px-3 text-right font-bold tracking-tight tabular-nums whitespace-nowrap">
                  {formatCurrency(row.principalAmount + row.interestAmount, currency)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-border bg-muted/30 font-bold">
              <td colSpan={2} className="py-2.5 px-3">
                Total
              </td>
              <td className="py-2.5 px-3 text-right tabular-nums">
                {formatCurrency(editedTotalCapital, currency)}
              </td>
              {hasInterest && (
                <td className="py-2.5 px-3 text-right tabular-nums">
                  {formatCurrency(editedTotalInterest, currency)}
                </td>
              )}
              <td className="py-2.5 px-3 text-right tabular-nums">
                {formatCurrency(editedTotalCapital + editedTotalInterest, currency)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-border/70">
        <button type="button" onClick={onBack} className={CC_BTN_SECONDARY}>
          <ArrowLeft className="w-4 h-4" />
          <span>Volver a datos</span>
        </button>
        <button type="button" disabled={submitting} onClick={onConfirm} className={CC_BTN_PRIMARY}>
          <span>{submitting ? 'Guardando...' : submitLabel}</span>
        </button>
      </div>
    </div>
  );
}

function WizardLiveSummaryPill({
  remainingCount,
  firstTotalAmount,
  totalCapital,
  totalInterest,
  currency,
}: {
  remainingCount: number;
  firstTotalAmount: number;
  totalCapital: number;
  totalInterest: number;
  currency: CurrencyInfo;
}) {
  if (totalCapital <= 0) return null;
  return (
    <div className="rounded-lg border border-border/70 bg-muted/30 px-3 py-2 text-xs text-foreground tabular-nums">
      <span className="font-semibold">
        {remainingCount} {remainingCount === 1 ? 'cuota' : 'cuotas'} de ~
        {formatCurrency(firstTotalAmount, currency)}
      </span>{' '}
      · Capital{' '}
      <span className="font-bold tracking-tight">{formatCurrency(totalCapital, currency)}</span>
      {totalInterest > 0 && (
        <>
          {' '}
          · Interés est.{' '}
          <span className="font-semibold">{formatCurrency(totalInterest, currency)}</span>
        </>
      )}
    </div>
  );
}

function getDefaultBaseInput(
  initialValue: CreditCardInstallmentWizardProps['initialValue'],
  isPreexisting: boolean,
): CreditCardInstallmentBaseInput {
  if (initialValue?.baseInput) return initialValue.baseInput;
  return isPreexisting ? 'PMT' : 'CAPITAL';
}

function getDefaultExtraKnowledge(
  initialValue: CreditCardInstallmentWizardProps['initialValue'],
  isPreexisting: boolean,
): CreditCardInstallmentExtraKnowledge {
  if (initialValue?.extraKnowledge) return initialValue.extraKnowledge;
  return isPreexisting ? 'ONLY_PMT' : 'PMT';
}

function isComputedPmtTooLow(params: {
  hasInterest: boolean;
  baseInput: CreditCardInstallmentBaseInput;
  extraKnowledge: CreditCardInstallmentExtraKnowledge;
  pmtStr: string;
  capitalStr: string;
  remainingCount: number;
}): boolean {
  if (!params.hasInterest) return false;
  const isPmtAndCapPair =
    (params.baseInput === 'PMT' && params.extraKnowledge === 'CAPITAL') ||
    (params.baseInput === 'CAPITAL' && params.extraKnowledge === 'PMT');
  if (!isPmtAndCapPair) return false;
  const pmt = Number(params.pmtStr);
  const cap = Number(params.capitalStr);
  return pmt > 0 && cap > 0 && pmt * params.remainingCount < cap;
}

interface WizardStep1FormProps {
  description: string;
  onDescriptionChange: (val: string) => void;
  isPreexisting: boolean;
  remainingCountStr: string;
  onRemainingCountChange: (val: string) => void;
  baseInput: CreditCardInstallmentBaseInput;
  onToggleBaseInput: () => void;
  currency: CurrencyInfo;
  decimals: number;
  pmtStr: string;
  onPmtChange: (val: string) => void;
  capitalStr: string;
  onCapitalChange: (val: string) => void;
  startInstallmentStr: string;
  onStartInstallmentChange: (val: string) => void;
  eligibleCategoryAccounts: AccountOption[];
  categoryAccountId: string;
  onCategoryChange: (id: string) => void;
  hasInterest: boolean;
  onHasInterestChange: (val: boolean) => void;
  extraKnowledge: CreditCardInstallmentExtraKnowledge;
  onExtraKnowledgeChange: (next: CreditCardInstallmentExtraKnowledge) => void;
  annualRateStr: string;
  onAnnualRateChange: (val: string) => void;
  isPmtTooLow: boolean;
  closedOpeningStatement: CreditCardInstallmentWizardProps['closedOpeningStatement'];
  openCyclePeriod: string;
  openCycleDueDate: string;
  firstStatementPeriod: string;
  onFirstStatementPeriodChange: (val: string) => void;
  showOtherMonths: boolean;
  onToggleOtherMonths: () => void;
  periodOptions: Array<{ period: string; label: string }>;
  remainingCount: number;
  firstPaymentMonth: string;
  lastPaymentMonth: string;
  firstTotalAmount: number;
  totalCapital: number;
  totalInterest: number;
  submitting: boolean;
  onCancel: () => void;
  onDirectAdd: () => void;
  onGoToPreview: () => void;
}

function WizardStep1Form(props: WizardStep1FormProps) {
  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="wiz-desc" className="block text-xs font-semibold text-foreground">
          ¿Qué compraste?
        </label>
        <input
          id="wiz-desc"
          type="text"
          value={props.description}
          onChange={(e) => props.onDescriptionChange(e.target.value)}
          placeholder="Ej. Heladera, Celular, Viaje..."
          className={CC_INPUT_CLASS}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <label htmlFor="wiz-count" className="block text-xs font-semibold text-foreground">
            {props.isPreexisting ? '¿Cuántas cuotas te faltan?' : 'Cantidad de cuotas'}
          </label>
          <input
            id="wiz-count"
            type="number"
            inputMode="numeric"
            min={props.isPreexisting ? 1 : 2}
            max={60}
            value={props.remainingCountStr}
            onChange={(e) => props.onRemainingCountChange(e.target.value)}
            className={cn(CC_INPUT_CLASS, 'tabular-nums')}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="wiz-base-amount"
              className="block text-xs font-semibold text-foreground truncate"
            >
              {getBaseAmountLabel(props.baseInput, props.isPreexisting)}
            </label>
            <button
              type="button"
              onClick={props.onToggleBaseInput}
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0 cursor-pointer"
            >
              <span>{props.baseInput === 'PMT' ? 'Usar monto total' : 'Usar valor cuota'}</span>
              <ArrowLeftRight className="w-3 h-3" />
            </button>
          </div>
          <div className="relative flex items-center">
            <span className="absolute left-3 text-xs font-semibold text-muted-foreground pointer-events-none">
              {props.currency.symbol}
            </span>
            <MoneyInput
              id="wiz-base-amount"
              decimalPlaces={props.decimals}
              value={props.baseInput === 'PMT' ? props.pmtStr : props.capitalStr}
              onValueChange={(raw) => {
                if (props.baseInput === 'PMT') props.onPmtChange(raw);
                else props.onCapitalChange(raw);
              }}
              placeholder={props.decimals === 0 ? '0' : '0,00'}
              className={cn(CC_INPUT_CLASS, 'pl-10 font-semibold')}
            />
          </div>
        </div>
      </div>

      {props.isPreexisting && (
        <div className="space-y-1.5">
          <label
            htmlFor="wiz-start-num"
            className="block text-xs font-medium text-muted-foreground"
          >
            Número de la próxima cuota (opcional, ej. 4 si ya pagaste 3)
          </label>
          <input
            id="wiz-start-num"
            type="number"
            inputMode="numeric"
            min={1}
            max={60}
            value={props.startInstallmentStr}
            onChange={(e) => props.onStartInstallmentChange(e.target.value)}
            className={cn(CC_INPUT_CLASS, 'sm:w-36 tabular-nums')}
          />
        </div>
      )}

      {!props.isPreexisting && props.eligibleCategoryAccounts.length > 0 && (
        <AccountPickerSheet
          accounts={props.eligibleCategoryAccounts}
          selectedAccountId={props.categoryAccountId}
          onSelect={(acc) => props.onCategoryChange(acc.id)}
          allowedTypes={[AccountType.EXPENSE, AccountType.ASSET]}
          label="Categoría"
          placeholder="Seleccionar categoría..."
          baseCurrency={props.currency}
        />
      )}

      <div className="space-y-2">
        <span className="block text-xs font-semibold text-foreground">
          ¿Esta compra tiene intereses?
        </span>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => props.onHasInterestChange(false)}
            className={cn(
              'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer',
              !props.hasInterest ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
            )}
          >
            No, sin interés
          </button>
          <button
            type="button"
            onClick={() => props.onHasInterestChange(true)}
            className={cn(
              'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer',
              props.hasInterest ? CC_CHIP_ACTIVE : CC_CHIP_INACTIVE,
            )}
          >
            Sí, con interés
          </button>
        </div>
      </div>

      {props.hasInterest && (
        <WizardInterestSection
          baseInput={props.baseInput}
          extraKnowledge={props.extraKnowledge}
          onChangeExtraKnowledge={props.onExtraKnowledgeChange}
          annualRateStr={props.annualRateStr}
          onChangeAnnualRate={props.onAnnualRateChange}
          capitalStr={props.capitalStr}
          onChangeCapital={props.onCapitalChange}
          pmtStr={props.pmtStr}
          onChangePmt={props.onPmtChange}
          decimals={props.decimals}
          isPmtTooLow={props.isPmtTooLow}
        />
      )}

      <WizardPeriodSelector
        isPreexisting={props.isPreexisting}
        closedOpeningStatement={props.closedOpeningStatement}
        openCyclePeriod={props.openCyclePeriod}
        openCycleDueDate={props.openCycleDueDate}
        firstStatementPeriod={props.firstStatementPeriod}
        onChangePeriod={props.onFirstStatementPeriodChange}
        showOtherMonths={props.showOtherMonths}
        onToggleOtherMonths={props.onToggleOtherMonths}
        periodOptions={props.periodOptions}
        remainingCount={props.remainingCount}
        firstPaymentMonth={props.firstPaymentMonth}
        lastPaymentMonth={props.lastPaymentMonth}
      />

      <WizardLiveSummaryPill
        remainingCount={props.remainingCount}
        firstTotalAmount={props.firstTotalAmount}
        totalCapital={props.totalCapital}
        totalInterest={props.totalInterest}
        currency={props.currency}
      />

      <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-border/70">
        <button type="button" onClick={props.onCancel} className={CC_BTN_SECONDARY}>
          Cancelar
        </button>
        {!props.hasInterest && (
          <button
            type="button"
            disabled={props.submitting}
            onClick={props.onDirectAdd}
            className={CC_BTN_TONAL}
          >
            Agregar directo
          </button>
        )}
        <button type="button" onClick={props.onGoToPreview} className={CC_BTN_PRIMARY}>
          <span>Ver preview de cuotas</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function CreditCardInstallmentWizard({
  mode,
  currency,
  defaultClosingDay,
  defaultDueDay,
  openCyclePeriod,
  closedOpeningStatement = null,
  accounts = [],
  initialValue,
  submitLabel = 'Confirmar cuotas',
  onCancel,
  onConfirm,
  submitting = false,
}: CreditCardInstallmentWizardProps) {
  const decimals = currency.decimalPlaces ?? 0;
  const isPreexisting = mode === 'PREEXISTING';
  const eligibleCategoryAccounts = useMemo(
    () =>
      accounts.filter(
        (a) =>
          (a.type === AccountType.EXPENSE || a.type === AccountType.ASSET) &&
          !a.isCashOrBank &&
          !a.isControlAccount,
      ),
    [accounts],
  );

  const [step, setStep] = useState<1 | 2>(1);
  const [description, setDescription] = useState(initialValue?.description || '');
  const [remainingCountStr, setRemainingCountStr] = useState(
    String(initialValue?.remainingCount ?? (isPreexisting ? 6 : 3)),
  );
  const [startInstallmentStr, setStartInstallmentStr] = useState(
    String(initialValue?.startInstallmentNumber ?? 1),
  );
  const [baseInput, setBaseInput] = useState<CreditCardInstallmentBaseInput>(() =>
    getDefaultBaseInput(initialValue, isPreexisting),
  );
  const [pmtStr, setPmtStr] = useState(
    initialValue?.installmentAmount ? String(initialValue.installmentAmount) : '',
  );
  const [capitalStr, setCapitalStr] = useState(
    initialValue?.capitalAmount ? String(initialValue.capitalAmount) : '',
  );
  const [hasInterest, setHasInterest] = useState<boolean>(Boolean(initialValue?.withInterest));
  const [extraKnowledge, setExtraKnowledge] = useState<CreditCardInstallmentExtraKnowledge>(() =>
    getDefaultExtraKnowledge(initialValue, isPreexisting),
  );
  const [annualRateStr, setAnnualRateStr] = useState(
    initialValue?.annualRate && initialValue.annualRate > 0 ? String(initialValue.annualRate) : '',
  );
  const [firstStatementPeriod, setFirstStatementPeriod] = useState(
    initialValue?.firstStatementPeriod || openCyclePeriod,
  );
  const [showOtherMonths, setShowOtherMonths] = useState(false);
  const [categoryAccountId, setCategoryAccountId] = useState(initialValue?.categoryAccountId || '');
  const [editedRows, setEditedRows] = useState<CreditCardInstallmentRowInput[] | null>(
    initialValue?.editedRows ?? null,
  );
  const [error, setError] = useState('');

  const remainingCount = Math.max(1, Math.min(60, Math.floor(Number(remainingCountStr) || 1)));
  const startInstallmentNumber = isPreexisting
    ? Math.max(1, Math.floor(Number(startInstallmentStr) || 1))
    : 1;
  const totalInstallmentsCount = startInstallmentNumber + remainingCount - 1;

  const firstCycleDueDateOverride =
    closedOpeningStatement && firstStatementPeriod === closedOpeningStatement.period
      ? closedOpeningStatement.dueDate
      : null;

  const scheduleParamsKey = JSON.stringify({
    remainingCount,
    startInstallmentNumber,
    baseInput,
    pmtStr,
    capitalStr,
    hasInterest,
    extraKnowledge: hasInterest ? extraKnowledge : undefined,
    annualRateStr: hasInterest ? annualRateStr : '',
    firstStatementPeriod,
    defaultClosingDay,
    defaultDueDay,
    firstCycleDueDateOverride,
    decimals,
  });
  const [editedRowsSourceKey, setEditedRowsSourceKey] = useState<string | null>(
    initialValue?.editedRows ? scheduleParamsKey : null,
  );

  const periodOptions = useMemo(() => {
    const start = closedOpeningStatement ? closedOpeningStatement.period : openCyclePeriod;
    return Array.from({ length: 12 }, (_, idx) => {
      const p = addMonthsToPeriod(start, idx);
      const due =
        closedOpeningStatement && p === closedOpeningStatement.period
          ? closedOpeningStatement.dueDate
          : computeCycleDatesForPeriod(p, defaultClosingDay, defaultDueDay).dueDate;
      return {
        period: p,
        label: `${formatStatementPeriodLabel(p)} · vence ${formatCardDateDayMonth(due)}`,
      };
    });
  }, [closedOpeningStatement, openCyclePeriod, defaultClosingDay, defaultDueDay]);

  const computed = useMemo(() => {
    const pmtVal = Number(pmtStr || 0);
    const capVal = Number(capitalStr || 0);
    const rateVal = Number(annualRateStr || 0);

    return buildCreditCardInstallmentSchedule({
      installmentsCount: remainingCount,
      startInstallmentNumber,
      firstStatementPeriod,
      defaultClosingDay,
      defaultDueDay,
      firstCycleDueDateOverride,
      decimalPlaces: decimals,
      baseInput,
      installmentAmount: pmtVal > 0 ? pmtVal : 0,
      capitalAmount: capVal > 0 ? capVal : 0,
      hasInterest,
      extraKnowledge: hasInterest ? extraKnowledge : undefined,
      annualRate: rateVal > 0 ? rateVal : 0,
    });
  }, [
    remainingCount,
    startInstallmentNumber,
    firstStatementPeriod,
    defaultClosingDay,
    defaultDueDay,
    firstCycleDueDateOverride,
    decimals,
    baseInput,
    pmtStr,
    capitalStr,
    hasInterest,
    extraKnowledge,
    annualRateStr,
  ]);

  const activeRows: CreditCardInstallmentRowInput[] = useMemo(() => {
    if (editedRows) return editedRows;
    return computed.rows.map((r) => ({
      installmentNumber: r.installmentNumber,
      targetStatementPeriod: r.targetStatementPeriod,
      principalAmount: r.principalAmount,
      interestAmount: r.interestAmount,
    }));
  }, [editedRows, computed.rows]);

  const toggleBaseInput = () => {
    setEditedRows(null);
    setEditedRowsSourceKey(null);
    if (baseInput === 'PMT') {
      setBaseInput('CAPITAL');
      setExtraKnowledge('PMT');
    } else {
      setBaseInput('PMT');
      setExtraKnowledge('ONLY_PMT');
    }
  };

  const validateStep1 = (): boolean => {
    const message = validateWizardStep1({
      description,
      isPreexisting,
      remainingCount,
      accountsCount: accounts.length,
      categoryAccountId,
      baseInput,
      pmtStr,
      capitalStr,
      hasInterest,
      extraKnowledge,
      annualRateStr,
      totalCapital: computed.totalCapital,
      hasZeroPrincipal: computed.rows.some((r) => r.principalAmount <= 0),
    });
    setError(message ?? '');
    return message === null;
  };

  const handleConfirmRows = async (rowsToSave: CreditCardInstallmentRowInput[]) => {
    setError('');
    if (rowsToSave.some((r) => r.principalAmount <= 0)) {
      setError('El capital de cada cuota debe ser mayor a 0.');
      return;
    }
    const totalCapital = roundCreditCardMoney(
      rowsToSave.reduce((s, r) => s + r.principalAmount, 0),
      decimals,
    );
    if (totalCapital <= 0) {
      setError('El capital total debe ser mayor a 0.');
      return;
    }
    await onConfirm({
      description: description.trim(),
      startInstallmentNumber,
      installmentsCount: totalInstallmentsCount,
      firstStatementPeriod: rowsToSave[0].targetStatementPeriod,
      withInterest: hasInterest || rowsToSave.some((r) => r.interestAmount > 0),
      categoryAccountId: isPreexisting ? null : categoryAccountId || null,
      totalCapital,
      installments: rowsToSave,
      wizardMeta: {
        baseInput,
        extraKnowledge,
        annualRate: Number(annualRateStr || 0),
        installmentAmount: Number(pmtStr || 0),
        capitalAmount: Number(capitalStr || 0),
        manuallyEdited: editedRows !== null,
      },
    });
  };

  const handleGoToPreview = () => {
    if (!validateStep1()) return;
    if (editedRows && editedRowsSourceKey !== scheduleParamsKey) {
      setEditedRows(null);
      setEditedRowsSourceKey(null);
    }
    setStep(2);
  };

  const handleDirectAdd = async () => {
    if (!validateStep1()) return;
    await handleConfirmRows(
      computed.rows.map((r) => ({
        installmentNumber: r.installmentNumber,
        targetStatementPeriod: r.targetStatementPeriod,
        principalAmount: r.principalAmount,
        interestAmount: r.interestAmount,
      })),
    );
  };

  const firstPaymentMonth =
    computed.rows.length > 0 ? computed.rows[0].dueDate.slice(0, 7) : firstStatementPeriod;
  const lastPaymentMonth =
    computed.rows.length > 0
      ? computed.rows[computed.rows.length - 1].dueDate.slice(0, 7)
      : firstPaymentMonth;
  const openCycleDueDate = computeCycleDatesForPeriod(
    openCyclePeriod,
    defaultClosingDay,
    defaultDueDay,
  ).dueDate;

  const isPmtTooLow = isComputedPmtTooLow({
    hasInterest,
    baseInput,
    extraKnowledge,
    pmtStr,
    capitalStr,
    remainingCount,
  });

  const editedTotalCapital = roundCreditCardMoney(
    activeRows.reduce((s, r) => s + r.principalAmount, 0),
    decimals,
  );
  const editedTotalInterest = roundCreditCardMoney(
    activeRows.reduce((s, r) => s + r.interestAmount, 0),
    decimals,
  );

  return (
    <div className="space-y-4">
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      {step === 1 ? (
        <WizardStep1Form
          description={description}
          onDescriptionChange={setDescription}
          isPreexisting={isPreexisting}
          remainingCountStr={remainingCountStr}
          onRemainingCountChange={(val) => {
            setRemainingCountStr(val);
            setEditedRows(null);
          }}
          baseInput={baseInput}
          onToggleBaseInput={toggleBaseInput}
          currency={currency}
          decimals={decimals}
          pmtStr={pmtStr}
          onPmtChange={(raw) => {
            setPmtStr(raw);
            setEditedRows(null);
          }}
          capitalStr={capitalStr}
          onCapitalChange={(raw) => {
            setCapitalStr(raw);
            setEditedRows(null);
          }}
          startInstallmentStr={startInstallmentStr}
          onStartInstallmentChange={setStartInstallmentStr}
          eligibleCategoryAccounts={eligibleCategoryAccounts}
          categoryAccountId={categoryAccountId}
          onCategoryChange={setCategoryAccountId}
          hasInterest={hasInterest}
          onHasInterestChange={(val) => {
            setHasInterest(val);
            setEditedRows(null);
          }}
          extraKnowledge={extraKnowledge}
          onExtraKnowledgeChange={setExtraKnowledge}
          annualRateStr={annualRateStr}
          onAnnualRateChange={setAnnualRateStr}
          isPmtTooLow={isPmtTooLow}
          closedOpeningStatement={closedOpeningStatement}
          openCyclePeriod={openCyclePeriod}
          openCycleDueDate={openCycleDueDate}
          firstStatementPeriod={firstStatementPeriod}
          onFirstStatementPeriodChange={setFirstStatementPeriod}
          showOtherMonths={showOtherMonths}
          onToggleOtherMonths={() => setShowOtherMonths((prev) => !prev)}
          periodOptions={periodOptions}
          remainingCount={remainingCount}
          firstPaymentMonth={firstPaymentMonth}
          lastPaymentMonth={lastPaymentMonth}
          firstTotalAmount={computed.rows[0]?.totalAmount ?? 0}
          totalCapital={computed.totalCapital}
          totalInterest={computed.totalInterest}
          submitting={submitting}
          onCancel={onCancel}
          onDirectAdd={() => void handleDirectAdd()}
          onGoToPreview={handleGoToPreview}
        />
      ) : (
        <WizardStep2Preview
          description={description}
          activeRows={activeRows}
          totalInstallmentsCount={totalInstallmentsCount}
          hasInterest={hasInterest}
          decimals={decimals}
          currency={currency}
          closedOpeningStatement={closedOpeningStatement}
          defaultClosingDay={defaultClosingDay}
          defaultDueDay={defaultDueDay}
          editedRows={editedRows}
          editedTotalCapital={editedTotalCapital}
          editedTotalInterest={editedTotalInterest}
          submitting={submitting}
          submitLabel={submitLabel}
          onResetAuto={() => {
            setEditedRows(null);
            setEditedRowsSourceKey(null);
          }}
          onUpdateRowField={(idx, field, value) => {
            const copy = activeRows.map((r, i) => (i === idx ? { ...r, [field]: value } : r));
            setEditedRows(copy);
            setEditedRowsSourceKey(scheduleParamsKey);
          }}
          onBack={() => setStep(1)}
          onConfirm={() => void handleConfirmRows(activeRows)}
        />
      )}
    </div>
  );
}
