'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AccountType,
  addMonthsToPeriod,
  computeCycleDatesForPeriod,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardCounterpartType,
  CreditCardDetailResponse,
  formatStatementPeriodLabel,
  parseMoneyNumber,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AlertCircle, ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { cn, formatCurrency, getErrorMessage, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import { MoneyInput } from '../ui/MoneyInput';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { CreditCardOriginTiles } from './CreditCardOriginTiles';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_INPUT_CLASS,
  getStatementStatusBadgeMeta,
} from './credit-card-ui';

interface DraftClosingChargeRow {
  id: string;
  concept: string;
  expenseAccountId: string;
  amountStr: string;
}

export interface AdjustStatementWorkspaceProps {
  detail: CreditCardDetailResponse;
  accounts: AccountOption[];
  period: string;
  initialOpenAdjust?: boolean;
  onReload: (targetPeriod?: string) => Promise<void>;
  onExitToCard: () => void;
}

let tempChargeCounter = 0;

function makeTempChargeId(): string {
  tempChargeCounter += 1;
  return `charge-tmp-${Date.now()}-${tempChargeCounter}`;
}

function resolveDefaultChargeExpenseId(accounts: AccountOption[]): string {
  const activeExpenses = accounts.filter(
    (a) => a.type === AccountType.EXPENSE && a.status === 'ACTIVE' && !a.isControlAccount,
  );
  const financial = activeExpenses.find((a) =>
    /inter[eé]s|comisi|bancari|mantenimiento|tarjeta/i.test(a.name),
  );
  return financial?.id || activeExpenses[0]?.id || '';
}

function buildInitialChargeRows(
  selectedCycle: CreditCardDetailResponse['selectedCycle'],
): DraftClosingChargeRow[] {
  return selectedCycle.closingCharges.map((ch) => ({
    id: ch.id,
    concept: ch.concept,
    expenseAccountId: ch.expenseAccountId,
    amountStr: String(ch.amount),
  }));
}

function validateStatementDates(
  closingDate: string,
  dueDate: string,
  nextClosingDate: string,
  nextDueDate: string,
): string | null {
  if (!closingDate || !dueDate) {
    return 'Indica las fechas de cierre y vencimiento.';
  }
  if (dueDate < closingDate) {
    return 'La fecha de vencimiento debe ser igual o posterior al cierre.';
  }
  if (nextClosingDate && nextClosingDate <= closingDate) {
    return 'El próximo cierre debe ser posterior al cierre de este resumen.';
  }
  if (nextClosingDate && nextDueDate && nextDueDate < nextClosingDate) {
    return 'El próximo vencimiento debe ser igual o posterior al próximo cierre.';
  }
  return null;
}

function buildClosingChargesPayload(
  charges: DraftClosingChargeRow[],
  decimals: number,
): {
  error?: string;
  closingCharges: Array<{ id: string; concept: string; expenseAccountId: string; amount: number }>;
} {
  const closingCharges: Array<{
    id: string;
    concept: string;
    expenseAccountId: string;
    amount: number;
  }> = [];
  for (const row of charges) {
    const amount = parseMoneyNumber(row.amountStr, decimals);
    if (amount === null || Math.abs(amount) < CREDIT_CARD_BALANCE_TOLERANCE) continue;
    if (!row.concept.trim()) {
      return { error: 'Cada cargo bancario debe tener un concepto.', closingCharges: [] };
    }
    if (!row.expenseAccountId) {
      return {
        error: 'Selecciona una categoría de gasto para cada cargo bancario.',
        closingCharges: [],
      };
    }
    closingCharges.push({
      id: row.id,
      concept: row.concept.trim(),
      expenseAccountId: row.expenseAccountId,
      amount: roundCreditCardMoney(amount, decimals),
    });
  }
  return { closingCharges };
}

function buildBalanceAdjustmentPayload(params: {
  adjustEnabled: boolean;
  parsedBankTotal: number | null;
  bankAdjustmentDelta: number;
  counterpartType: CreditCardCounterpartType;
  counterpartAccountId: string;
  decimals: number;
}): {
  error?: string;
  balanceAdjustment: {
    bankTotal: number;
    counterpartType: CreditCardCounterpartType;
    counterpartAccountId: string | null;
  } | null;
} {
  const {
    adjustEnabled,
    parsedBankTotal,
    bankAdjustmentDelta,
    counterpartType,
    counterpartAccountId,
    decimals,
  } = params;
  if (!adjustEnabled || parsedBankTotal === null || !Number.isFinite(parsedBankTotal)) {
    return { balanceAdjustment: null };
  }
  if (
    Math.abs(bankAdjustmentDelta) >= CREDIT_CARD_BALANCE_TOLERANCE &&
    counterpartType !== 'CAPITAL_ADJUSTMENT' &&
    !counterpartAccountId
  ) {
    return {
      error: 'Selecciona una cuenta para reflejar el ajuste de saldo.',
      balanceAdjustment: null,
    };
  }
  return {
    balanceAdjustment: {
      bankTotal: roundCreditCardMoney(parsedBankTotal, decimals),
      counterpartType,
      counterpartAccountId:
        counterpartType === 'CAPITAL_ADJUSTMENT' ? null : counterpartAccountId || null,
    },
  };
}

function getDeltaTextClass(delta: number): string {
  if (Math.abs(delta) < CREDIT_CARD_BALANCE_TOLERANCE) return 'text-muted-foreground';
  return delta < 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground';
}

export function AdjustStatementWorkspace({
  detail,
  accounts,
  period,
  initialOpenAdjust = false,
  onReload,
  onExitToCard,
}: AdjustStatementWorkspaceProps) {
  const { card, selectedCycle } = detail;
  const decimals = card.decimalPlaces ?? 0;
  const currency = useMemo<CurrencyInfo>(
    () => ({
      code: card.currencyCode,
      symbol: card.currencySymbol,
      decimalPlaces: decimals,
    }),
    [card.currencyCode, card.currencySymbol, decimals],
  );
  const statusMeta = getStatementStatusBadgeMeta(selectedCycle.derivedStatus);
  const defaultExpenseId = useMemo(() => resolveDefaultChargeExpenseId(accounts), [accounts]);
  const nextPeriod = addMonthsToPeriod(period, 1);
  const defaultNextDates = useMemo(
    () => computeCycleDatesForPeriod(nextPeriod, card.defaultClosingDay, card.defaultDueDay),
    [nextPeriod, card.defaultClosingDay, card.defaultDueDay],
  );

  const [closingDate, setClosingDate] = useState(selectedCycle.closingDate);
  const [dueDate, setDueDate] = useState(selectedCycle.dueDate);
  const [nextClosingDate, setNextClosingDate] = useState(
    selectedCycle.nextClosingDate || defaultNextDates.closingDate,
  );
  const [nextDueDate, setNextDueDate] = useState(
    selectedCycle.nextDueDate || defaultNextDates.dueDate,
  );
  const [minimumPaymentStr, setMinimumPaymentStr] = useState(
    selectedCycle.minimumPayment !== null ? String(selectedCycle.minimumPayment) : '',
  );
  const [charges, setCharges] = useState<DraftClosingChargeRow[]>(() =>
    buildInitialChargeRows(selectedCycle),
  );

  const hasInitialAdjustment = Boolean(selectedCycle.balanceAdjustmentMeta);
  const [adjustEnabled, setAdjustEnabled] = useState(initialOpenAdjust || hasInitialAdjustment);
  const [bankTotalStr, setBankTotalStr] = useState(
    selectedCycle.balanceAdjustmentMeta
      ? String(selectedCycle.balanceAdjustmentMeta.bankTotal)
      : '',
  );
  const [counterpartType, setCounterpartType] = useState<CreditCardCounterpartType>(
    selectedCycle.balanceAdjustmentMeta?.counterpartType || 'CAPITAL_ADJUSTMENT',
  );
  const [counterpartAccountId, setCounterpartAccountId] = useState(
    selectedCycle.balanceAdjustmentMeta?.counterpartAccountId || '',
  );

  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setClosingDate(selectedCycle.closingDate);
    setDueDate(selectedCycle.dueDate);
    setNextClosingDate(selectedCycle.nextClosingDate || defaultNextDates.closingDate);
    setNextDueDate(selectedCycle.nextDueDate || defaultNextDates.dueDate);
    setMinimumPaymentStr(
      selectedCycle.minimumPayment !== null ? String(selectedCycle.minimumPayment) : '',
    );
    setCharges(buildInitialChargeRows(selectedCycle));
    if (selectedCycle.balanceAdjustmentMeta) {
      setAdjustEnabled(true);
      setBankTotalStr(String(selectedCycle.balanceAdjustmentMeta.bankTotal));
      setCounterpartType(selectedCycle.balanceAdjustmentMeta.counterpartType);
      setCounterpartAccountId(selectedCycle.balanceAdjustmentMeta.counterpartAccountId || '');
    }
  }, [selectedCycle, defaultNextDates.closingDate, defaultNextDates.dueDate]);

  const baseWithoutChargesOrAdjustment = useMemo(() => {
    const existingChargesSum = selectedCycle.closingCharges.reduce(
      (sum, ch) => sum + Number(ch.amount || 0),
      0,
    );
    return roundCreditCardMoney(
      selectedCycle.totalStatement - existingChargesSum - selectedCycle.balanceAdjustment,
      decimals,
    );
  }, [
    selectedCycle.totalStatement,
    selectedCycle.closingCharges,
    selectedCycle.balanceAdjustment,
    decimals,
  ]);

  const draftChargesTotal = useMemo(() => {
    return roundCreditCardMoney(
      charges.reduce((sum, ch) => {
        const parsed = parseMoneyNumber(ch.amountStr, decimals);
        return sum + (parsed !== null && Number.isFinite(parsed) ? parsed : 0);
      }, 0),
      decimals,
    );
  }, [charges, decimals]);

  const projectedTotalBeforeAdjustment = useMemo(
    () => roundCreditCardMoney(baseWithoutChargesOrAdjustment + draftChargesTotal, decimals),
    [baseWithoutChargesOrAdjustment, draftChargesTotal, decimals],
  );

  const parsedBankTotal = parseMoneyNumber(bankTotalStr, decimals);
  const bankAdjustmentDelta = useMemo(() => {
    if (!adjustEnabled || parsedBankTotal === null || !Number.isFinite(parsedBankTotal)) {
      return 0;
    }
    return roundCreditCardMoney(parsedBankTotal - projectedTotalBeforeAdjustment, decimals);
  }, [adjustEnabled, parsedBankTotal, projectedTotalBeforeAdjustment, decimals]);

  const projectedFinalTotal = useMemo(
    () =>
      adjustEnabled && parsedBankTotal !== null && Number.isFinite(parsedBankTotal)
        ? roundCreditCardMoney(parsedBankTotal, decimals)
        : projectedTotalBeforeAdjustment,
    [adjustEnabled, parsedBankTotal, projectedTotalBeforeAdjustment, decimals],
  );

  const handleAddCharge = () => {
    setCharges((prev) => [
      ...prev,
      {
        id: makeTempChargeId(),
        concept: '',
        expenseAccountId: defaultExpenseId,
        amountStr: '',
      },
    ]);
  };

  const handleUpdateCharge = (
    id: string,
    patch: Partial<Pick<DraftClosingChargeRow, 'concept' | 'expenseAccountId' | 'amountStr'>>,
  ) => {
    setCharges((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const handleRemoveCharge = (id: string) => {
    setCharges((prev) => prev.filter((row) => row.id !== id));
  };

  const isDisabledCard = card.status !== 'ACTIVE';

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current || isDisabledCard) return;
    setError('');

    const dateError = validateStatementDates(closingDate, dueDate, nextClosingDate, nextDueDate);
    if (dateError) {
      setError(dateError);
      return;
    }

    const chargesResult = buildClosingChargesPayload(charges, decimals);
    if (chargesResult.error) {
      setError(chargesResult.error);
      return;
    }

    const adjustmentResult = buildBalanceAdjustmentPayload({
      adjustEnabled,
      parsedBankTotal,
      bankAdjustmentDelta,
      counterpartType,
      counterpartAccountId,
      decimals,
    });
    if (adjustmentResult.error) {
      setError(adjustmentResult.error);
      return;
    }

    const { closingCharges } = chargesResult;
    const { balanceAdjustment } = adjustmentResult;

    const parsedMinPayment = parseMoneyNumber(minimumPaymentStr, decimals);

    submittingRef.current = true;
    setSubmitting(true);
    try {
      await api.creditCards.adjustStatement(card.id, period, {
        closingDate,
        dueDate,
        nextClosingDate: nextClosingDate || null,
        nextDueDate: nextDueDate || null,
        minimumPayment:
          parsedMinPayment !== null && Number.isFinite(parsedMinPayment) && parsedMinPayment >= 0
            ? roundCreditCardMoney(parsedMinPayment, decimals)
            : null,
        closingCharges,
        balanceAdjustment,
      });
      await onReload(period);
      onExitToCard();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'No se pudieron guardar los ajustes del resumen.'));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [
    isDisabledCard,
    closingDate,
    dueDate,
    nextClosingDate,
    nextDueDate,
    charges,
    decimals,
    adjustEnabled,
    parsedBankTotal,
    bankAdjustmentDelta,
    counterpartType,
    counterpartAccountId,
    minimumPaymentStr,
    card.id,
    period,
    onReload,
    onExitToCard,
  ]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        void handleSubmit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSubmit]);

  return (
    <div className="max-w-7xl mx-auto p-4 md:p-8 space-y-6 pb-28">
      {/* Header */}
      <div className="space-y-1.5">
        <Link
          href={`/credit-cards/${card.id}?period=${period}`}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Volver a {card.name}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Ajustar resumen · {formatStatementPeriodLabel(period)}
          </h1>
          <span
            className={cn(
              'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border',
              statusMeta.badgeClass,
            )}
          >
            {statusMeta.label}
          </span>
        </div>

        <p className="text-sm text-muted-foreground">
          Actualiza las fechas reales, cargos bancarios o el total informado por tu banco.
        </p>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-5">
          {/* Block 1: Dates & Minimum Payment */}
          <section className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                1. Fechas del resumen y pago mínimo
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Las fechas definen cuándo cierra el período y cuándo vence el pago.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="adjust-closing-date"
                  className="block text-xs font-semibold text-foreground"
                >
                  Fecha de cierre
                </label>
                <input
                  id="adjust-closing-date"
                  type="date"
                  disabled={isDisabledCard}
                  value={closingDate}
                  onChange={(e) => setClosingDate(e.target.value)}
                  className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="adjust-due-date"
                  className="block text-xs font-semibold text-foreground"
                >
                  Fecha de vencimiento
                </label>
                <input
                  id="adjust-due-date"
                  type="date"
                  disabled={isDisabledCard}
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="adjust-next-closing-date"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  Próximo cierre (opcional)
                </label>
                <input
                  id="adjust-next-closing-date"
                  type="date"
                  disabled={isDisabledCard}
                  value={nextClosingDate}
                  onChange={(e) => setNextClosingDate(e.target.value)}
                  className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="adjust-next-due-date"
                  className="block text-xs font-medium text-muted-foreground"
                >
                  Próximo vencimiento (opcional)
                </label>
                <input
                  id="adjust-next-due-date"
                  type="date"
                  disabled={isDisabledCard}
                  value={nextDueDate}
                  onChange={(e) => setNextDueDate(e.target.value)}
                  className={cn(CC_INPUT_CLASS, 'tabular-nums')}
                />
              </div>
            </div>

            <div className="max-w-xs space-y-1.5">
              <label
                htmlFor="adjust-min-payment"
                className="block text-xs font-semibold text-foreground"
              >
                Pago mínimo (opcional)
              </label>
              <MoneyInput
                id="adjust-min-payment"
                disabled={isDisabledCard}
                decimalPlaces={decimals}
                currencySymbol={currency.symbol}
                value={minimumPaymentStr}
                onValueChange={(raw) => setMinimumPaymentStr(raw)}
                placeholder="0"
                className={CC_INPUT_CLASS}
              />
            </div>
          </section>

          {/* Block 2: Closing Charges */}
          <section className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  2. Cargos bancarios del mes (opcional)
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Agrega mantenimiento, seguro, IVA, mora u otros cargos del resumen.
                </p>
              </div>
              {!isDisabledCard && (
                <button type="button" onClick={handleAddCharge} className={CC_BTN_SECONDARY}>
                  <Plus className="w-3.5 h-3.5" />
                  <span>Agregar cargo</span>
                </button>
              )}
            </div>

            {charges.length === 0 ? (
              <p className="text-xs text-muted-foreground rounded-lg border border-dashed border-border px-4 py-3">
                Sin cargos bancarios agregados para este resumen.
              </p>
            ) : (
              <div className="space-y-3">
                {charges.map((row, idx) => (
                  <div
                    key={row.id}
                    className="rounded-lg border border-border/80 bg-muted/20 p-3 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
                  >
                    <div className="md:col-span-4 space-y-1">
                      <label
                        htmlFor={`charge-concept-${row.id}`}
                        className="block text-xs font-medium text-muted-foreground"
                      >
                        Concepto
                      </label>
                      <input
                        id={`charge-concept-${row.id}`}
                        type="text"
                        disabled={isDisabledCard}
                        value={row.concept}
                        onChange={(e) => handleUpdateCharge(row.id, { concept: e.target.value })}
                        placeholder="Ej. Mantenimiento"
                        className={cn(CC_INPUT_CLASS, 'bg-card')}
                      />
                    </div>

                    <div className="md:col-span-4">
                      <AccountPickerSheet
                        accounts={accounts}
                        selectedAccountId={row.expenseAccountId}
                        onSelect={(acc) => handleUpdateCharge(row.id, { expenseAccountId: acc.id })}
                        allowedTypes={[AccountType.EXPENSE]}
                        label="Categoría de gasto"
                        placeholder="Seleccionar gasto..."
                        prioritizeFinancialExpenses
                        disabled={isDisabledCard}
                        baseCurrency={currency}
                      />
                    </div>

                    <div className="md:col-span-3 space-y-1">
                      <label
                        htmlFor={`charge-amount-${row.id}`}
                        className="block text-xs font-medium text-muted-foreground"
                      >
                        Monto
                      </label>
                      <MoneyInput
                        id={`charge-amount-${row.id}`}
                        aria-label={`Monto cargo ${idx + 1}`}
                        disabled={isDisabledCard}
                        allowNegative
                        decimalPlaces={decimals}
                        currencySymbol={currency.symbol}
                        value={row.amountStr}
                        onValueChange={(raw) => handleUpdateCharge(row.id, { amountStr: raw })}
                        placeholder="0"
                        className={cn(CC_INPUT_CLASS, 'bg-card text-right')}
                      />
                    </div>

                    <div className="md:col-span-1 flex justify-end">
                      <button
                        type="button"
                        disabled={isDisabledCard}
                        aria-label={`Quitar cargo ${idx + 1}`}
                        onClick={() => handleRemoveCharge(row.id)}
                        className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:text-rose-600 transition cursor-pointer disabled:opacity-40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Block 3: Bank Balance Adjustment */}
          <section className="rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  3. Ajustar saldo al total del banco (opcional)
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Si tu resumen bancario muestra otro total, registra la diferencia automáticamente.
                </p>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer shrink-0 min-h-11">
                <input
                  type="checkbox"
                  disabled={isDisabledCard}
                  checked={adjustEnabled}
                  onChange={(e) => setAdjustEnabled(e.target.checked)}
                  className="w-4 h-4 rounded border-border accent-indigo-600"
                />
                <span>Ajustar al banco</span>
              </label>
            </div>

            {adjustEnabled && (
              <div className="space-y-4 pt-1 border-t border-border/70">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="adjust-bank-total"
                      className="block text-xs font-semibold text-foreground"
                    >
                      Total según tu banco
                    </label>
                    <MoneyInput
                      id="adjust-bank-total"
                      disabled={isDisabledCard}
                      allowNegative
                      decimalPlaces={decimals}
                      currencySymbol={currency.symbol}
                      value={bankTotalStr}
                      onValueChange={(raw) => setBankTotalStr(raw)}
                      placeholder="0"
                      className={CC_INPUT_CLASS}
                    />
                  </div>

                  <div className="rounded-lg border border-border/70 bg-muted/30 px-3.5 py-2.5">
                    <div className="text-xs text-muted-foreground">Diferencia a ajustar</div>
                    <div
                      className={cn(
                        'text-base font-bold tracking-tight tabular-nums mt-0.5',
                        getDeltaTextClass(bankAdjustmentDelta),
                      )}
                    >
                      {bankAdjustmentDelta > 0 ? '+' : ''}
                      {formatCurrency(bankAdjustmentDelta, currency)}
                    </div>
                  </div>
                </div>

                {Math.abs(bankAdjustmentDelta) >= CREDIT_CARD_BALANCE_TOLERANCE && (
                  <CreditCardOriginTiles
                    value={counterpartType}
                    onChange={(next) => {
                      setCounterpartType(next);
                      setCounterpartAccountId('');
                    }}
                    accountId={counterpartAccountId}
                    onAccountChange={setCounterpartAccountId}
                    accounts={accounts}
                    baseCurrency={currency}
                    mode="STATEMENT_ADJUSTMENT"
                    deltaSign={bankAdjustmentDelta > 0 ? 'INCREASE' : 'DECREASE'}
                  />
                )}
              </div>
            )}
          </section>
        </div>

        {/* Sticky live summary sidebar */}
        <aside className="lg:col-span-4 lg:sticky lg:top-6 rounded-xl border border-border bg-card p-5 space-y-4 shadow-xs">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Resumen en vivo</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Vista previa de cómo quedará {formatStatementPeriodLabel(period)}.
            </p>
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Base del resumen</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {formatCurrency(baseWithoutChargesOrAdjustment, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Cargos bancarios</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {draftChargesTotal > 0 ? '+' : ''}
                {formatCurrency(draftChargesTotal, currency)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-muted-foreground">Ajuste de saldo</span>
              <span className="font-semibold tabular-nums text-foreground text-right">
                {bankAdjustmentDelta > 0 ? '+' : ''}
                {formatCurrency(bankAdjustmentDelta, currency)}
              </span>
            </div>

            <div className="border-t border-border pt-3 flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-foreground">Total del resumen</span>
              <span
                data-testid="adjust-live-total"
                className="text-xl font-bold tracking-tight tabular-nums text-foreground text-right"
              >
                {formatCurrency(projectedFinalTotal, currency)}
              </span>
            </div>
          </div>

          <p className="text-xs text-muted-foreground rounded-lg bg-muted/40 px-3 py-2">
            Los intereses de cuotas con fecha de cierre vencida se registran automáticamente al
            guardar.
          </p>
        </aside>
      </div>

      {/* Sticky footer */}
      <div className="fixed bottom-16 lg:bottom-0 left-0 right-0 z-30 border-t border-border bg-card/95 backdrop-blur-xs px-4 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-muted-foreground hidden sm:inline">
            Atajo: Ctrl+Enter para guardar
          </span>
          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onExitToCard}
              disabled={submitting}
              className={CC_BTN_SECONDARY}
            >
              Cancelar
            </button>
            <button
              type="button"
              disabled={submitting || isDisabledCard}
              onClick={() => void handleSubmit()}
              className={CC_BTN_PRIMARY}
            >
              <span>{submitting ? 'Guardando...' : 'Guardar cambios'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
