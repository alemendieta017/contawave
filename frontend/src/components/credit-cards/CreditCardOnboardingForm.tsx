'use client';

import React, { useMemo, useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardOnboardingScheduleResolution,
  PreexistingInstallmentInput,
  resolveCreditCardOnboardingSchedule,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { cn, formatCurrency, type CurrencyInfo } from '../../lib/utils';
import { MoneyInput } from '../ui/MoneyInput';
import {
  CreditCardInstallmentWizard,
  CreditCardInstallmentWizardResult,
} from './CreditCardInstallmentWizard';
import {
  CC_BTN_TONAL,
  CC_INPUT_CLASS,
  formatCardDateShort,
  getTodayLocalIso,
} from './credit-card-ui';

interface CreditCardOnboardingCurrencyOption {
  id: string;
  code: string;
  name: string;
  symbol: string;
  decimalPlaces: number;
  rateToBase?: number;
  isBase?: boolean;
}

export interface CreditCardOnboardingDraft {
  localId?: string;
  name: string;
  currencyId: string;
  creditLimit: string;
  totalDebtToday: string;
  nextClosingDate: string;
  nextDueDate: string;
  hasInstallments?: boolean;
  preexistingInstallments?: PreexistingInstallmentInput[];
}

export function createEmptyCreditCardOnboardingDraft(
  currencyId = '',
  localId?: string,
): CreditCardOnboardingDraft {
  return {
    ...(localId ? { localId } : {}),
    name: '',
    currencyId,
    creditLimit: '',
    totalDebtToday: '',
    nextClosingDate: '',
    nextDueDate: '',
    hasInstallments: false,
    preexistingInstallments: [],
  };
}

function diffDaysBetweenIso(a: string, b: string): number {
  const [ay, am, ad] = a.slice(0, 10).split('-').map(Number);
  const [by, bm, bd] = b.slice(0, 10).split('-').map(Number);
  return Math.round((Date.UTC(ay, am - 1, ad) - Date.UTC(by, bm - 1, bd)) / 86_400_000);
}

function getPreexistingPlanCapital(
  item: PreexistingInstallmentInput,
  decimalPlaces: number,
): number {
  if (item.installments && item.installments.length > 0) {
    return roundCreditCardMoney(
      item.installments.reduce((s, r) => s + r.principalAmount, 0),
      decimalPlaces,
    );
  }
  const rem = Math.max(1, item.installmentsCount - item.startInstallmentNumber + 1);
  return roundCreditCardMoney(rem * (item.principalPerInstallment ?? 0), decimalPlaces);
}

export function validateCreditCardOnboardingDraft(
  draft: CreditCardOnboardingDraft,
  decimalPlaces: number,
  labelOverride?: string,
): { error: string | null; creditLimit: number | null; totalDebtToday: number } {
  const label = labelOverride || draft.name.trim() || 'la tarjeta';

  if (!draft.name.trim()) {
    return {
      error: labelOverride
        ? `Ingresá el nombre de ${labelOverride}.`
        : 'El nombre de la tarjeta es obligatorio.',
      creditLimit: null,
      totalDebtToday: 0,
    };
  }

  let creditLimit: number | null = null;
  if (draft.creditLimit.trim() !== '') {
    const parsedLimit = Number(draft.creditLimit);
    if (!Number.isFinite(parsedLimit) || parsedLimit <= 0) {
      return {
        error: `La línea de crédito de "${label}" debe ser mayor a 0.`,
        creditLimit: null,
        totalDebtToday: 0,
      };
    }
    creditLimit = roundCreditCardMoney(parsedLimit, decimalPlaces);
  }

  let totalDebtToday = 0;
  if (draft.totalDebtToday.trim() !== '') {
    const parsedDebt = Number(draft.totalDebtToday);
    if (!Number.isFinite(parsedDebt) || parsedDebt < 0) {
      return {
        error: `La deuda total hoy de "${label}" no puede ser negativa.`,
        creditLimit,
        totalDebtToday: 0,
      };
    }
    totalDebtToday = roundCreditCardMoney(parsedDebt, decimalPlaces);
  }

  if (!draft.nextClosingDate.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(draft.nextClosingDate.trim())) {
    return {
      error: `Indicá la fecha de próximo cierre de "${label}".`,
      creditLimit,
      totalDebtToday,
    };
  }

  if (!draft.nextDueDate.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(draft.nextDueDate.trim())) {
    return {
      error: `Indicá la fecha de próximo vencimiento de "${label}".`,
      creditLimit,
      totalDebtToday,
    };
  }

  if (Math.abs(diffDaysBetweenIso(draft.nextClosingDate, draft.nextDueDate)) > 45) {
    return {
      error: `Las fechas de cierre y vencimiento de "${label}" no pueden estar separadas por más de 45 días.`,
      creditLimit,
      totalDebtToday,
    };
  }

  const plans = draft.preexistingInstallments ?? [];
  if (plans.length > 0) {
    const sumCap = roundCreditCardMoney(
      plans.reduce((s, p) => s + getPreexistingPlanCapital(p, decimalPlaces), 0),
      decimalPlaces,
    );
    if (sumCap > totalDebtToday + CREDIT_CARD_BALANCE_TOLERANCE) {
      return {
        error: 'El capital de las cuotas supera tu deuda total hoy.',
        creditLimit,
        totalDebtToday,
      };
    }
  }

  return { error: null, creditLimit, totalDebtToday };
}

export interface CreditCardOnboardingFormProps {
  draft: CreditCardOnboardingDraft;
  onChange: (patch: Partial<CreditCardOnboardingDraft>) => void;
  selectedCurrency: CurrencyInfo;
  showCurrencySelect?: boolean;
  currencies?: CreditCardOnboardingCurrencyOption[];
  idPrefix?: string;
  todayIso?: string;
}

function getPlanSamplePmt(item: PreexistingInstallmentInput): number {
  if (item.installments && item.installments.length > 0) {
    return item.installments[0].principalAmount + (item.installments[0].interestAmount ?? 0);
  }
  return item.principalPerInstallment ?? 0;
}

function getPlanRemainingCount(item: PreexistingInstallmentInput): number {
  return (
    item.installments?.length ??
    Math.max(1, item.installmentsCount - item.startInstallmentNumber + 1)
  );
}

function buildPreexistingWizardInitialValue(
  editingItem: PreexistingInstallmentInput | undefined,
  editingIndex: number | null,
  planMetaByIndex: Record<number, CreditCardInstallmentWizardResult['wizardMeta']>,
  decimals: number,
) {
  if (!editingItem) return undefined;
  const savedMeta = editingIndex !== null ? planMetaByIndex[editingIndex] : undefined;
  return {
    description: editingItem.description,
    remainingCount: getPlanRemainingCount(editingItem),
    startInstallmentNumber: editingItem.startInstallmentNumber,
    firstStatementPeriod: editingItem.firstStatementPeriod,
    withInterest: editingItem.withInterest,
    baseInput: savedMeta?.baseInput,
    extraKnowledge: savedMeta?.extraKnowledge,
    annualRate: editingItem.annualRate ?? savedMeta?.annualRate,
    installmentAmount: savedMeta?.installmentAmount || getPlanSamplePmt(editingItem),
    capitalAmount: savedMeta?.capitalAmount || getPreexistingPlanCapital(editingItem, decimals),
    chargeRules: editingItem.chargeRules,
    calculatorMeta: editingItem.calculatorMeta,
    editedRows:
      savedMeta?.manuallyEdited ||
      editingItem.installments?.some((r) => (r.manualOverrides?.length ?? 0) > 0)
        ? editingItem.installments
        : undefined,
  };
}

function buildClosedOpeningStatement(schedule: CreditCardOnboardingScheduleResolution | null) {
  if (!schedule?.shouldPersistClosedOpeningStatement) return null;
  return {
    period: schedule.openingStatementPeriod,
    closingDate: schedule.openingStatementClosingDate,
    dueDate: schedule.openingStatementDueDate,
  };
}

export function CreditCardOnboardingForm({
  draft,
  onChange,
  selectedCurrency,
  showCurrencySelect = false,
  currencies = [],
  idPrefix = 'cc',
  todayIso,
}: CreditCardOnboardingFormProps) {
  const decimals = selectedCurrency.decimalPlaces ?? 0;
  const effectiveToday = todayIso || getTodayLocalIso();
  const [wizardOpen, setWizardOpen] = useState(false);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [planMetaByIndex, setPlanMetaByIndex] = useState<
    Record<number, CreditCardInstallmentWizardResult['wizardMeta']>
  >({});

  const numericDebt = useMemo(() => {
    if (!draft.totalDebtToday.trim()) return 0;
    const parsed = Number(draft.totalDebtToday);
    return Number.isFinite(parsed) && parsed >= 0 ? roundCreditCardMoney(parsed, decimals) : 0;
  }, [draft.totalDebtToday, decimals]);

  const schedule = useMemo<CreditCardOnboardingScheduleResolution | null>(() => {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(draft.nextClosingDate) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(draft.nextDueDate)
    ) {
      return null;
    }
    if (Math.abs(diffDaysBetweenIso(draft.nextClosingDate, draft.nextDueDate)) > 45) {
      return null;
    }
    return resolveCreditCardOnboardingSchedule({
      todayIso: effectiveToday,
      openingDate: effectiveToday,
      openingBalance: numericDebt,
      nextClosingDate: draft.nextClosingDate,
      nextDueDate: draft.nextDueDate,
    });
  }, [draft.nextClosingDate, draft.nextDueDate, effectiveToday, numericDebt]);

  const statusLine = useMemo(() => {
    if (!schedule) return null;
    if (numericDebt > 0 && schedule.shouldPersistClosedOpeningStatement) {
      return `Extracto cerrado vence ${formatCardDateShort(schedule.openingStatementDueDate)}`;
    }
    if (numericDebt > 0) {
      return `Ciclo en curso · vence ${formatCardDateShort(schedule.openCycleDueDate)}`;
    }
    return `Sin deuda · Próximo cierre ${formatCardDateShort(schedule.openCycleClosingDate)}`;
  }, [numericDebt, schedule]);

  const preexistingPlans = draft.preexistingInstallments ?? [];
  const totalPlansCapital = roundCreditCardMoney(
    preexistingPlans.reduce((s, p) => s + getPreexistingPlanCapital(p, decimals), 0),
    decimals,
  );
  const exceedsTotalDebt =
    preexistingPlans.length > 0 && totalPlansCapital > numericDebt + CREDIT_CARD_BALANCE_TOLERANCE;
  const statementRemainder = roundCreditCardMoney(
    Math.max(0, numericDebt - totalPlansCapital),
    decimals,
  );

  const handleWizardConfirm = (result: CreditCardInstallmentWizardResult) => {
    const newItem: PreexistingInstallmentInput = {
      description: result.description,
      startInstallmentNumber: result.startInstallmentNumber,
      installmentsCount: result.installmentsCount,
      withInterest: result.withInterest,
      annualRate: result.annualRate,
      isEstimated: result.isEstimated,
      chargeRules: result.chargeRules,
      calculatorMeta: result.calculatorMeta,
      interestPerInstallment: 0,
      firstStatementPeriod: result.firstStatementPeriod,
      installments: result.installments,
    };

    const next = [...preexistingPlans];
    const targetIdx =
      editingIndex !== null && editingIndex >= 0 && editingIndex < next.length
        ? editingIndex
        : next.length;
    if (editingIndex !== null && editingIndex >= 0 && editingIndex < next.length) {
      next[editingIndex] = newItem;
    } else {
      next.push(newItem);
    }

    if (result.wizardMeta) {
      setPlanMetaByIndex((prev) => ({ ...prev, [targetIdx]: result.wizardMeta }));
    }
    onChange({ hasInstallments: true, preexistingInstallments: next });
    setWizardOpen(false);
    setEditingIndex(null);
  };

  const handleRemovePlan = (idx: number) => {
    const next = preexistingPlans.filter((_, i) => i !== idx);
    setPlanMetaByIndex((prev) => {
      const remapped: Record<number, CreditCardInstallmentWizardResult['wizardMeta']> = {};
      Object.entries(prev).forEach(([dayKey, val]) => {
        const keyNum = Number(dayKey);
        if (keyNum < idx) remapped[keyNum] = val;
        else if (keyNum > idx) remapped[keyNum - 1] = val;
      });
      return remapped;
    });
    onChange({ preexistingInstallments: next });
  };

  const nameId = `${idPrefix}-name`;
  const currencyId = `${idPrefix}-currency`;
  const limitId = `${idPrefix}-limit`;
  const debtId = `${idPrefix}-debt`;
  const closingId = `${idPrefix}-closing-date`;
  const dueId = `${idPrefix}-due-date`;
  const instCheckId = `${idPrefix}-has-installments`;

  if (wizardOpen) {
    const editingItem = editingIndex !== null ? preexistingPlans[editingIndex] : undefined;

    return (
      <div className="rounded-xl border border-border bg-card p-4">
        <CreditCardInstallmentWizard
          mode="PREEXISTING"
          currency={selectedCurrency}
          defaultClosingDay={schedule?.defaultClosingDay ?? 20}
          defaultDueDay={schedule?.defaultDueDay ?? 5}
          openCyclePeriod={schedule?.openCyclePeriod ?? effectiveToday.slice(0, 7)}
          closedOpeningStatement={buildClosedOpeningStatement(schedule)}
          initialValue={buildPreexistingWizardInitialValue(
            editingItem,
            editingIndex,
            planMetaByIndex,
            decimals,
          )}
          onCancel={() => {
            setWizardOpen(false);
            setEditingIndex(null);
          }}
          onConfirm={handleWizardConfirm}
        />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <div className={cn('space-y-1.5', !showCurrencySelect && 'sm:col-span-2')}>
          <label htmlFor={nameId} className="block text-xs font-semibold text-foreground">
            Nombre de la tarjeta
          </label>
          <input
            id={nameId}
            type="text"
            required
            value={draft.name}
            onChange={(e) => onChange({ name: e.target.value })}
            placeholder="Ej. Visa Itaú, Mastercard Ueno..."
            className={CC_INPUT_CLASS}
          />
        </div>

        {showCurrencySelect && (
          <div className="space-y-1.5">
            <label htmlFor={currencyId} className="block text-xs font-semibold text-foreground">
              Moneda
            </label>
            <select
              id={currencyId}
              value={draft.currencyId}
              onChange={(e) => onChange({ currencyId: e.target.value })}
              className={CC_INPUT_CLASS}
            >
              {currencies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} — {c.name} ({c.symbol})
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor={limitId} className="block text-xs font-semibold text-foreground">
            Línea de crédito (opcional)
          </label>
          <div className="relative flex items-center">
            <span className="absolute left-3 text-xs font-semibold text-muted-foreground pointer-events-none">
              {selectedCurrency.symbol}
            </span>
            <MoneyInput
              id={limitId}
              decimalPlaces={decimals}
              value={draft.creditLimit}
              onValueChange={(raw) => onChange({ creditLimit: raw })}
              placeholder="Sin límite definido"
              className={cn(CC_INPUT_CLASS, 'pl-10 font-medium')}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={debtId} className="block text-xs font-semibold text-foreground">
            Deuda total hoy
          </label>
          <div className="relative flex items-center">
            <span className="absolute left-3 text-xs font-semibold text-muted-foreground pointer-events-none">
              {selectedCurrency.symbol}
            </span>
            <MoneyInput
              id={debtId}
              decimalPlaces={decimals}
              value={draft.totalDebtToday}
              onValueChange={(raw) => {
                const trimmed = raw.trim();
                const parsed = trimmed === '' ? 0 : Number(trimmed);
                if (!Number.isFinite(parsed) || parsed <= 0) {
                  setPlanMetaByIndex({});
                  onChange({
                    totalDebtToday: raw,
                    hasInstallments: false,
                    preexistingInstallments: [],
                  });
                } else {
                  onChange({ totalDebtToday: raw });
                }
              }}
              placeholder={decimals === 0 ? '0' : '0,00'}
              className={cn(CC_INPUT_CLASS, 'pl-10 font-semibold')}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={closingId} className="block text-xs font-semibold text-foreground">
            Próximo cierre
          </label>
          <input
            id={closingId}
            type="date"
            required
            value={draft.nextClosingDate}
            onChange={(e) => onChange({ nextClosingDate: e.target.value })}
            className={cn(CC_INPUT_CLASS, 'tabular-nums')}
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor={dueId} className="block text-xs font-semibold text-foreground">
            Próximo vencimiento
          </label>
          <input
            id={dueId}
            type="date"
            required
            value={draft.nextDueDate}
            onChange={(e) => onChange({ nextDueDate: e.target.value })}
            className={cn(CC_INPUT_CLASS, 'tabular-nums')}
          />
        </div>
      </div>

      {statusLine && (
        <p
          data-testid={`${idPrefix}-schedule-status`}
          className="text-xs text-muted-foreground tabular-nums"
        >
          {statusLine}
          {numericDebt > 0 && ` · ${formatCurrency(numericDebt, selectedCurrency)}`}
        </p>
      )}

      {numericDebt > 0 && (
        <div className="space-y-3 pt-2 border-t border-border/60">
          <label
            htmlFor={instCheckId}
            className="inline-flex items-center gap-2.5 text-xs font-semibold text-foreground cursor-pointer select-none min-h-9"
          >
            <input
              id={instCheckId}
              type="checkbox"
              checked={Boolean(draft.hasInstallments || preexistingPlans.length > 0)}
              onChange={(e) => {
                const checked = e.target.checked;
                onChange({
                  hasInstallments: checked,
                  ...(checked ? {} : { preexistingInstallments: [] }),
                });
              }}
              className="w-4 h-4 rounded border-border accent-primary"
            />
            <span>Una parte de esta deuda está en cuotas</span>
            <span className="text-muted-foreground font-normal">(Opcional)</span>
          </label>

          {(draft.hasInstallments || preexistingPlans.length > 0) && (
            <div className="space-y-2.5">
              {preexistingPlans.map((plan, idx) => {
                const cap = getPreexistingPlanCapital(plan, decimals);
                const count =
                  plan.installments?.length ??
                  Math.max(1, plan.installmentsCount - plan.startInstallmentNumber + 1);
                const samplePmt =
                  plan.installments && plan.installments.length > 0
                    ? plan.installments[0].principalAmount +
                      (plan.installments[0].interestAmount ?? 0)
                    : (plan.principalPerInstallment ?? 0);

                return (
                  <div
                    key={`${plan.description}-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 truncate">
                      <span className="font-semibold text-foreground">{plan.description}</span>
                      <span className="text-muted-foreground tabular-nums">
                        {' '}
                        · {count} × ~{formatCurrency(samplePmt, selectedCurrency)} · Capital{' '}
                        {formatCurrency(cap, selectedCurrency)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Editar ${plan.description}`}
                        onClick={() => {
                          setEditingIndex(idx);
                          setWizardOpen(true);
                        }}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Quitar ${plan.description}`}
                        onClick={() => handleRemovePlan(idx)}
                        className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => {
                  setEditingIndex(null);
                  setWizardOpen(true);
                }}
                className={CC_BTN_TONAL}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar compra en cuotas</span>
              </button>

              {preexistingPlans.length > 0 && (
                <p
                  className={cn(
                    'text-xs tabular-nums',
                    exceedsTotalDebt
                      ? 'font-medium text-rose-600 dark:text-rose-400'
                      : 'text-muted-foreground',
                  )}
                >
                  {exceedsTotalDebt
                    ? `El capital de las cuotas (${formatCurrency(totalPlansCapital, selectedCurrency)}) supera tu deuda total hoy (${formatCurrency(numericDebt, selectedCurrency)}).`
                    : `En cuotas: ${formatCurrency(totalPlansCapital, selectedCurrency)} · Resto en extracto: ${formatCurrency(statementRemainder, selectedCurrency)}`}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
