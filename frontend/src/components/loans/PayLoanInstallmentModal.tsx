'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AccountType,
  LOAN_PRINCIPAL_TOLERANCE,
  LoanDto,
  LoanInstallmentDto,
} from '@sistema-contable/shared';
import { AlertCircle, Banknote, ChevronDown, Plus, RotateCcw, TrendingDown, X } from 'lucide-react';
import { cn, formatCurrency } from '../../lib/utils';
import { api } from '../../services/api';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import AccountModal from '../AccountModal';
import {
  extractAccountsList,
  formatAmountInput,
  formatLoanShortDate,
  getLoanEditHref,
  getTodayLocalIso,
  normalizeAmountInput,
  parseNumericInput,
  pickDefaultInterestExpenseAccount,
  roundToCurrencyDecimals,
} from './loan-ui';

interface DraftExtraCharge {
  key: string;
  label: string;
  expenseAccountId: string;
  amountRaw: string;
}

interface PayLoanInstallmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  loan: LoanDto;
  installment: LoanInstallmentDto;
  accounts: AccountOption[];
  onSuccess: (updated: LoanDto) => Promise<void> | void;
  onAccountsChanged?: (newAccounts: AccountOption[]) => void;
}

export default function PayLoanInstallmentModal({
  isOpen,
  onClose,
  loan,
  installment,
  accounts,
  onSuccess,
  onAccountsChanged,
}: PayLoanInstallmentModalProps) {
  const currencyInfo = useMemo(
    () => ({
      code: loan.currencyCode,
      symbol: loan.currencySymbol,
      decimalPlaces: loan.decimalPlaces,
    }),
    [loan.currencyCode, loan.currencySymbol, loan.decimalPlaces],
  );
  const decimals = loan.decimalPlaces ?? 0;

  const activeChargeColumns = useMemo(
    () =>
      loan.chargeColumns
        .filter((c) => c.isActive)
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [loan.chargeColumns],
  );

  const defaultPaymentAccountId = useMemo(() => {
    const activeLiquid = accounts.filter(
      (a) => a.status !== 'INACTIVE' && a.isCashOrBank && !a.isControlAccount,
    );
    if (
      loan.defaultPaymentAccountId &&
      activeLiquid.some((a) => a.id === loan.defaultPaymentAccountId)
    ) {
      return loan.defaultPaymentAccountId;
    }
    return activeLiquid[0]?.id || '';
  }, [accounts, loan.defaultPaymentAccountId]);

  const computeInitialChargeState = useCallback(() => {
    const included: string[] = [];
    const rawMap: Record<string, string> = {};
    for (const col of activeChargeColumns) {
      const pending = installment.pendingCharges[col.id] ?? 0;
      if (pending > 0.0001) {
        included.push(col.id);
        rawMap[col.id] = String(pending);
      } else {
        rawMap[col.id] = '';
      }
    }
    return { included, rawMap };
  }, [activeChargeColumns, installment.pendingCharges]);

  const [paymentAccountId, setPaymentAccountId] = useState(defaultPaymentAccountId);
  const [paidAt, setPaidAt] = useState(getTodayLocalIso());
  const [principalRaw, setPrincipalRaw] = useState(String(installment.pendingPrincipal || 0));
  const [includedChargeIds, setIncludedChargeIds] = useState<string[]>(
    () => computeInitialChargeState().included,
  );
  const [chargesRaw, setChargesRaw] = useState<Record<string, string>>(
    () => computeInitialChargeState().rawMap,
  );
  const [extraCharges, setExtraCharges] = useState<DraftExtraCharge[]>([]);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [pendingFocusKey, setPendingFocusKey] = useState<string | null>(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState<{
    initialName: string;
    initialType: AccountType;
    isCashOrBank: boolean;
    onCreated: (createdId: string) => void;
  } | null>(null);

  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!isOpen) return;
    const { included, rawMap } = computeInitialChargeState();
    setPaymentAccountId(defaultPaymentAccountId);
    setPaidAt(getTodayLocalIso());
    setPrincipalRaw(installment.pendingPrincipal > 0 ? String(installment.pendingPrincipal) : '0');
    setIncludedChargeIds(included);
    setChargesRaw(rawMap);
    setExtraCharges([]);
    setAddMenuOpen(false);
    setError('');
    setPendingFocusKey(null);
  }, [isOpen, installment, defaultPaymentAccountId, computeInitialChargeState]);

  useEffect(() => {
    if (!pendingFocusKey) return;
    const target = inputRefs.current[pendingFocusKey];
    if (target) {
      target.focus();
      target.select();
    }
    setPendingFocusKey(null);
  }, [pendingFocusKey, includedChargeIds, extraCharges]);

  const includedChargeSet = useMemo(() => new Set(includedChargeIds), [includedChargeIds]);

  const includedChargeColumns = useMemo(
    () => activeChargeColumns.filter((col) => includedChargeSet.has(col.id)),
    [activeChargeColumns, includedChargeSet],
  );

  const omittedChargeColumns = useMemo(
    () => activeChargeColumns.filter((col) => !includedChargeSet.has(col.id)),
    [activeChargeColumns, includedChargeSet],
  );

  const principalAmount = parseNumericInput(principalRaw, decimals);
  const principalExceedsPending =
    principalAmount > installment.pendingPrincipal + LOAN_PRINCIPAL_TOLERANCE;
  const isPartialPrincipal =
    principalAmount > 0 &&
    roundToCurrencyDecimals(installment.pendingPrincipal - principalAmount, decimals) > 0;

  const chargeAmounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const col of includedChargeColumns) {
      const val = parseNumericInput(chargesRaw[col.id] || '0', decimals);
      if (val > 0) {
        map[col.id] = val;
      }
    }
    return map;
  }, [includedChargeColumns, chargesRaw, decimals]);

  const parsedExtraCharges = useMemo(
    () =>
      extraCharges.map((ec) => ({
        ...ec,
        amount: parseNumericInput(ec.amountRaw || '0', decimals),
      })),
    [extraCharges, decimals],
  );

  const totalToPay = useMemo(() => {
    const chargesSum = Object.values(chargeAmounts).reduce((sum, v) => sum + v, 0);
    const extraSum = parsedExtraCharges.reduce((sum, ec) => sum + ec.amount, 0);
    return roundToCurrencyDecimals(principalAmount + chargesSum + extraSum, decimals);
  }, [principalAmount, chargeAmounts, parsedExtraCharges, decimals]);

  const totalDiffFromPlanned = useMemo(
    () => roundToCurrencyDecimals(totalToPay - installment.pendingTotal, decimals),
    [totalToPay, installment.pendingTotal, decimals],
  );

  const hasChangesFromPlanned = useMemo(() => {
    if (Math.abs(principalAmount - installment.pendingPrincipal) > 0.0001) return true;
    if (extraCharges.length > 0) return true;
    for (const col of activeChargeColumns) {
      const pending = installment.pendingCharges[col.id] ?? 0;
      const current = includedChargeSet.has(col.id)
        ? parseNumericInput(chargesRaw[col.id] || '0', decimals)
        : 0;
      if (Math.abs(current - pending) > 0.0001) return true;
      if (pending <= 0.0001 && includedChargeSet.has(col.id)) return true;
    }
    return false;
  }, [
    principalAmount,
    installment.pendingPrincipal,
    installment.pendingCharges,
    extraCharges.length,
    activeChargeColumns,
    includedChargeSet,
    chargesRaw,
    decimals,
  ]);

  const selectedPaymentAccount = useMemo(
    () => accounts.find((a) => a.id === paymentAccountId),
    [accounts, paymentAccountId],
  );

  const handleAddPlanCharge = (colId: string) => {
    const pending = installment.pendingCharges[colId] ?? 0;
    setIncludedChargeIds((prev) => (prev.includes(colId) ? prev : [...prev, colId]));
    setChargesRaw((prev) => ({
      ...prev,
      [colId]: pending > 0.0001 ? String(pending) : '',
    }));
    setAddMenuOpen(false);
    setPendingFocusKey(`charge-${colId}`);
  };

  const handleRemovePlanCharge = (colId: string) => {
    setIncludedChargeIds((prev) => prev.filter((id) => id !== colId));
    setChargesRaw((prev) => ({
      ...prev,
      [colId]: '',
    }));
  };

  const handleAddExtraCharge = () => {
    const defaultExp = pickDefaultInterestExpenseAccount(accounts);
    const nextKey = `extra_${Date.now()}_${extraCharges.length}`;
    setExtraCharges((prev) => [
      ...prev,
      {
        key: nextKey,
        label: '',
        expenseAccountId: defaultExp?.id || '',
        amountRaw: '',
      },
    ]);
    setAddMenuOpen(false);
    setPendingFocusKey(`extra-label-${nextKey}`);
  };

  const handleAddChargeTrigger = () => {
    if (omittedChargeColumns.length === 0) {
      handleAddExtraCharge();
      return;
    }
    setAddMenuOpen((prev) => !prev);
  };

  const handleRemoveExtraCharge = (key: string) => {
    setExtraCharges((prev) => prev.filter((item) => item.key !== key));
  };

  const handleRestorePlanned = () => {
    const { included, rawMap } = computeInitialChargeState();
    setPrincipalRaw(installment.pendingPrincipal > 0 ? String(installment.pendingPrincipal) : '0');
    setIncludedChargeIds(included);
    setChargesRaw(rawMap);
    setExtraCharges([]);
    setAddMenuOpen(false);
    setError('');
  };

  const submitPayment = useCallback(async () => {
    if (submitting) return;
    if (!paymentAccountId) {
      setError('Debe seleccionar una cuenta de pago.');
      return;
    }
    if (principalExceedsPending) {
      setError(
        'El capital ingresado supera el pendiente de la cuota. Usá «Ir a Adelantar capital» para registrar un adelanto.',
      );
      return;
    }

    const extraPayloads = [];
    for (const ec of parsedExtraCharges) {
      if (!ec.label.trim()) {
        setError('Ingresá un concepto para el cargo puntual (ej. Mora, Comisión).');
        return;
      }
      if (!ec.expenseAccountId) {
        setError(`Seleccioná una categoría de gasto para «${ec.label.trim()}».`);
        return;
      }
      if (ec.amount <= 0) {
        setError(`El monto del cargo puntual «${ec.label.trim()}» debe ser mayor a 0.`);
        return;
      }
      extraPayloads.push({
        label: ec.label.trim(),
        expenseAccountId: ec.expenseAccountId,
        amount: ec.amount,
      });
    }

    if (totalToPay <= 0) {
      setError('El total a pagar debe ser mayor a 0.');
      return;
    }

    try {
      setSubmitting(true);
      setError('');
      const payload: Parameters<typeof api.loans.payInstallment>[1] = {
        paymentAccountId,
        paidAt,
        allocatedPrincipal: principalAmount,
        allocatedCharges: chargeAmounts,
      };
      if (extraPayloads.length > 0) {
        payload.extraCharges = extraPayloads;
      }
      const updated = await api.loans.payInstallment(installment.id, payload);
      await onSuccess(updated);
      onClose();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'No se pudo registrar el pago de la cuota.';
      setError(message || 'No se pudo registrar el pago de la cuota.');
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    paymentAccountId,
    principalExceedsPending,
    principalAmount,
    installment.id,
    parsedExtraCharges,
    totalToPay,
    paidAt,
    chargeAmounts,
    onSuccess,
    onClose,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting && !quickCreateOpen) {
        if (addMenuOpen) {
          setAddMenuOpen(false);
          return;
        }
        onClose();
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.key === 'Enter' &&
        !submitting &&
        !quickCreateOpen &&
        !principalExceedsPending
      ) {
        e.preventDefault();
        void submitPayment();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    submitting,
    quickCreateOpen,
    addMenuOpen,
    principalExceedsPending,
    onClose,
    submitPayment,
  ]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pay-loan-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="bg-card border border-border rounded-t-2xl sm:rounded-xl shadow-2xl w-full max-w-2xl max-h-dvh overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-secondary text-accent-foreground flex items-center justify-center shrink-0">
              <Banknote className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="pay-loan-modal-title"
                className="text-base font-bold text-foreground truncate"
              >
                Pagar cuota #{installment.installmentNumber}
              </h2>
              <p className="text-xs text-muted-foreground truncate">
                {loan.name} · Vence {formatLoanShortDate(installment.dueDate)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="min-h-11 min-w-11 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitPayment();
          }}
          className="p-5 space-y-4"
        >
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Payment Source & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <AccountPickerSheet
                label="Cuenta de pago"
                accounts={accounts}
                selectedAccountId={paymentAccountId}
                onSelect={(acc) => setPaymentAccountId(acc.id)}
                filterMode="CASH_BANK"
                baseCurrency={currencyInfo}
                placeholder="Seleccionar cuenta líquida..."
                onQuickCreateAccount={(initialName, suggestedType) =>
                  setQuickCreateOpen({
                    initialName,
                    initialType: suggestedType || AccountType.ASSET,
                    isCashOrBank: true,
                    onCreated: (id) => setPaymentAccountId(id),
                  })
                }
              />
            </div>

            <div className="sm:col-span-5">
              <label
                className="block text-xs font-semibold text-muted-foreground mb-1"
                htmlFor="pay-loan-date"
              >
                Fecha de pago
              </label>
              <input
                id="pay-loan-date"
                type="date"
                value={paidAt}
                onChange={(e) => setPaidAt(e.target.value)}
                required
                className="w-full min-h-11 px-3 py-2 rounded-lg border border-input bg-card text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>
          </div>

          {/* Unified Accounting Breakdown Table */}
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            {/* Table Section Header */}
            <div className="px-3.5 py-2.5 bg-card-tint border-b border-border flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-foreground">Desglose del pago</span>
              <div className="flex items-center gap-3 text-xs">
                <span className="text-muted-foreground tabular-nums">
                  Previsto:{' '}
                  <strong className="font-bold tracking-tight text-foreground">
                    {formatCurrency(installment.pendingTotal, currencyInfo)}
                  </strong>
                </span>
                {hasChangesFromPlanned && (
                  <button
                    type="button"
                    onClick={handleRestorePlanned}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-accent-foreground hover:underline cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Restaurar previsto</span>
                  </button>
                )}
              </div>
            </div>

            {/* Desktop Column Headers */}
            <div className="hidden sm:grid sm:grid-cols-12 items-center gap-2 px-3.5 py-2 bg-muted/40 border-b border-border text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
              <span className="col-span-6 text-left">Concepto / Cuenta</span>
              <span className="col-span-2 text-right">Previsto</span>
              <span className="col-span-3 text-right">Importe ({loan.currencySymbol})</span>
              <span className="col-span-1 text-right" aria-hidden="true" />
            </div>

            {/* Line Items */}
            <div className="divide-y divide-border/70">
              {/* Core Row: Capital */}
              <div className="px-3.5 py-2.5 grid grid-cols-12 items-center gap-x-2 gap-y-2">
                <div className="col-span-12 sm:col-span-6 min-w-0">
                  <label
                    htmlFor="pay-loan-principal"
                    className="block text-sm font-semibold text-foreground truncate"
                  >
                    Capital
                  </label>
                  <span className="block text-2xs text-muted-foreground truncate">
                    {loan.liabilityAccountName}
                  </span>
                </div>

                <div className="col-span-6 sm:col-span-2 text-left sm:text-right text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                  <span className="sm:hidden">Previsto: </span>
                  {formatCurrency(installment.pendingPrincipal, currencyInfo)}
                </div>

                <div className="col-span-6 sm:col-span-3">
                  <input
                    id="pay-loan-principal"
                    type="text"
                    aria-label={`Capital (${loan.currencySymbol})`}
                    aria-invalid={principalExceedsPending || undefined}
                    inputMode={decimals === 0 ? 'numeric' : 'decimal'}
                    placeholder="0"
                    value={formatAmountInput(principalRaw, decimals)}
                    onChange={(e) => {
                      const nextRaw = normalizeAmountInput(e.target.value, decimals);
                      setPrincipalRaw(nextRaw);
                    }}
                    className={cn(
                      'w-full min-h-11 sm:min-h-9 px-2.5 py-1.5 rounded-lg border bg-background text-sm text-right font-bold tracking-tight tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      principalExceedsPending
                        ? 'border-rose-500 dark:border-rose-400'
                        : 'border-input',
                    )}
                  />
                </div>

                <div className="hidden sm:flex sm:col-span-1 justify-end" aria-hidden="true">
                  <span className="w-8" />
                </div>
              </div>

              {/* Dynamic Plan Charge Columns */}
              {includedChargeColumns.map((col) => {
                const pending = installment.pendingCharges[col.id] ?? 0;
                return (
                  <div
                    key={col.id}
                    data-testid={`plan-charge-row-${col.id}`}
                    className="px-3.5 py-2.5 grid grid-cols-12 items-center gap-x-2 gap-y-2"
                  >
                    <div className="col-span-10 sm:col-span-6 order-1 min-w-0">
                      <label
                        htmlFor={`pay-loan-charge-${col.id}`}
                        className="block text-sm font-semibold text-foreground truncate"
                      >
                        {col.name}
                      </label>
                      <span className="block text-2xs text-muted-foreground truncate">
                        {col.expenseAccountName}
                      </span>
                    </div>

                    <div className="col-span-6 sm:col-span-2 order-3 sm:order-2 text-left sm:text-right text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                      <span className="sm:hidden">Previsto: </span>
                      {pending > 0.0001 ? formatCurrency(pending, currencyInfo) : '—'}
                    </div>

                    <div className="col-span-6 sm:col-span-3 order-4 sm:order-3">
                      <input
                        id={`pay-loan-charge-${col.id}`}
                        ref={(el) => {
                          inputRefs.current[`charge-${col.id}`] = el;
                        }}
                        type="text"
                        aria-label={`${col.name} (${loan.currencySymbol})`}
                        inputMode={decimals === 0 ? 'numeric' : 'decimal'}
                        placeholder="0"
                        value={formatAmountInput(chargesRaw[col.id] ?? '', decimals)}
                        onChange={(e) =>
                          setChargesRaw((prev) => ({
                            ...prev,
                            [col.id]: normalizeAmountInput(e.target.value, decimals),
                          }))
                        }
                        className="w-full min-h-11 sm:min-h-9 px-2.5 py-1.5 rounded-lg border border-input bg-background text-sm text-right font-bold tracking-tight tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-1 order-2 sm:order-4 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemovePlanCharge(col.id)}
                        aria-label={`Quitar ${col.name}`}
                        title={`Quitar ${col.name} de este pago`}
                        className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* One-Off Extra Charges (Inline in the same accounting table) */}
              {extraCharges.map((ec, idx) => {
                const expName =
                  accounts.find((a) => a.id === ec.expenseAccountId)?.name || 'Elegir categoría';
                return (
                  <div
                    key={ec.key}
                    data-testid={`extra-charge-row-${idx + 1}`}
                    className="px-3.5 py-2.5 grid grid-cols-12 items-center gap-x-2 gap-y-2 bg-muted/15"
                  >
                    <div className="col-span-10 sm:col-span-6 order-1 min-w-0 space-y-1">
                      <input
                        ref={(el) => {
                          inputRefs.current[`extra-label-${ec.key}`] = el;
                        }}
                        type="text"
                        aria-label={`Concepto cargo puntual ${idx + 1}`}
                        placeholder="Concepto (ej. Mora, Comisión)"
                        value={ec.label}
                        onChange={(e) =>
                          setExtraCharges((prev) =>
                            prev.map((item) =>
                              item.key === ec.key ? { ...item, label: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-full min-h-10 sm:min-h-8 px-2.5 py-1 rounded-lg border border-input bg-background text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                      <div>
                        <AccountPickerSheet
                          accounts={accounts}
                          selectedAccountId={ec.expenseAccountId}
                          onSelect={(acc) =>
                            setExtraCharges((prev) =>
                              prev.map((item) =>
                                item.key === ec.key ? { ...item, expenseAccountId: acc.id } : item,
                              ),
                            )
                          }
                          filterMode="EXPENSES"
                          prioritizeFinancialExpenses={true}
                          label="Categoría del cargo"
                          baseCurrency={currencyInfo}
                          onQuickCreateAccount={(initialName, suggestedType) =>
                            setQuickCreateOpen({
                              initialName,
                              initialType: suggestedType || AccountType.EXPENSE,
                              isCashOrBank: false,
                              onCreated: (newId) =>
                                setExtraCharges((prev) =>
                                  prev.map((item) =>
                                    item.key === ec.key
                                      ? { ...item, expenseAccountId: newId }
                                      : item,
                                  ),
                                ),
                            })
                          }
                          renderTrigger={({ open }) => (
                            <button
                              type="button"
                              onClick={open}
                              aria-label={`Categoría cargo puntual ${idx + 1}`}
                              className="max-w-full inline-flex items-center gap-1 px-2 py-1 min-h-8 sm:min-h-6 rounded-md bg-secondary/70 hover:bg-secondary text-2xs font-medium text-muted-foreground hover:text-foreground cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              <span className="truncate">{expName}</span>
                              <ChevronDown className="w-3 h-3 shrink-0" />
                            </button>
                          )}
                        />
                      </div>
                    </div>

                    <div className="col-span-6 sm:col-span-2 order-3 sm:order-2 text-left sm:text-right">
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-secondary text-3xs font-medium text-muted-foreground">
                        Puntual
                      </span>
                    </div>

                    <div className="col-span-6 sm:col-span-3 order-4 sm:order-3">
                      <input
                        type="text"
                        aria-label={`Monto cargo puntual ${idx + 1}`}
                        inputMode={decimals === 0 ? 'numeric' : 'decimal'}
                        placeholder="0"
                        value={formatAmountInput(ec.amountRaw, decimals)}
                        onChange={(e) =>
                          setExtraCharges((prev) =>
                            prev.map((item) =>
                              item.key === ec.key
                                ? {
                                    ...item,
                                    amountRaw: normalizeAmountInput(e.target.value, decimals),
                                  }
                                : item,
                            ),
                          )
                        }
                        className="w-full min-h-11 sm:min-h-9 px-2.5 py-1.5 rounded-lg border border-input bg-background text-sm text-right font-bold tracking-tight tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      />
                    </div>

                    <div className="col-span-2 sm:col-span-1 order-2 sm:order-4 flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleRemoveExtraCharge(ec.key)}
                        aria-label={`Quitar cargo puntual ${idx + 1}`}
                        title="Quitar cargo puntual"
                        className="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Unified Add Charge Action */}
            <div className="px-3.5 py-2.5 bg-muted/25 border-t border-border/70">
              <button
                type="button"
                onClick={handleAddChargeTrigger}
                aria-expanded={omittedChargeColumns.length > 0 ? addMenuOpen : undefined}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-9 sm:min-h-8 rounded-lg border border-dashed border-border hover:border-ring hover:bg-secondary/60 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Agregar cargo</span>
                {omittedChargeColumns.length > 0 && (
                  <ChevronDown
                    className={cn('w-3.5 h-3.5 transition-transform', addMenuOpen && 'rotate-180')}
                  />
                )}
              </button>

              {addMenuOpen && omittedChargeColumns.length > 0 && (
                <div
                  data-testid="add-charge-menu"
                  className="mt-2 rounded-lg border border-border bg-card divide-y divide-border/60 shadow-xs overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={handleAddExtraCharge}
                    className="w-full px-3 py-2.5 min-h-11 sm:min-h-9 flex items-center justify-between gap-2 text-left text-xs font-semibold text-foreground hover:bg-secondary/60 cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Plus className="w-3.5 h-3.5 text-accent-foreground shrink-0" />
                      <span className="truncate">Nuevo cargo puntual (mora, comisión...)</span>
                    </span>
                  </button>

                  <div className="px-3 py-1.5 bg-muted/30 text-3xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Rubros de este préstamo
                  </div>

                  {omittedChargeColumns.map((col) => (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => handleAddPlanCharge(col.id)}
                      className="w-full px-3 py-2 min-h-11 sm:min-h-9 flex items-center justify-between gap-2 text-left hover:bg-secondary/60 cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-foreground truncate">
                          {col.name}
                        </span>
                        <span className="block text-3xs text-muted-foreground truncate">
                          {col.expenseAccountName}
                        </span>
                      </span>
                      <Plus className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Total Debited Footer */}
            <div className="px-3.5 py-3 bg-card-tint border-t border-border flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-bold text-foreground">Total a debitar</div>
                <div className="text-2xs text-muted-foreground truncate">
                  De {selectedPaymentAccount?.name || 'cuenta seleccionada'}
                  {Math.abs(totalDiffFromPlanned) > 0.0001 && (
                    <span className="tabular-nums">
                      {' '}
                      · {totalDiffFromPlanned > 0 ? '+' : '-'}
                      {formatCurrency(Math.abs(totalDiffFromPlanned), currencyInfo)} vs. previsto
                    </span>
                  )}
                </div>
              </div>
              <span
                data-testid="loan-payment-total"
                className="text-base font-bold tracking-tight tabular-nums text-foreground shrink-0"
              >
                {formatCurrency(totalToPay, currencyInfo)}
              </span>
            </div>
          </div>

          {/* Principal Guidance Notices */}
          {principalExceedsPending && (
            <div
              role="alert"
              className="rounded-xl border border-border bg-card-tint p-3.5 space-y-2.5 text-xs"
            >
              <div className="flex items-start gap-2 text-foreground">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <p>
                  El capital ingresado supera el pendiente de la cuota #
                  {installment.installmentNumber}. Para pagar capital adicional sin distorsionar tus
                  cuotas futuras, registrá un adelanto.
                </p>
              </div>
              <Link
                href={getLoanEditHref(loan.id, 'prepay')}
                onClick={onClose}
                className="inline-flex items-center justify-center gap-1.5 min-h-11 sm:min-h-9 px-3.5 py-2 rounded-lg border border-border bg-card text-xs font-semibold text-foreground hover:bg-muted transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <TrendingDown className="w-3.5 h-3.5" />
                <span>Ir a Adelantar capital</span>
              </Link>
            </div>
          )}

          {isPartialPrincipal && (
            <div className="rounded-xl border border-border bg-card-tint p-3 text-xs text-muted-foreground">
              Se registrará como abono parcial. Si tu banco cambió el capital de esta cuota,
              actualizalo en{' '}
              <Link
                href={getLoanEditHref(loan.id)}
                onClick={onClose}
                className="rounded font-semibold text-foreground underline hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Editar préstamo
              </Link>
              .
            </div>
          )}

          {/* Modal Footer Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <span className="hidden sm:inline text-xs text-muted-foreground">
              Ctrl+Enter para confirmar
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="flex-1 sm:flex-initial px-4 py-2.5 min-h-11 sm:min-h-10 rounded-lg border border-border bg-card text-xs font-bold text-foreground hover:bg-muted cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting || principalExceedsPending}
                className={cn(
                  'flex-1 sm:flex-initial px-5 py-2.5 min-h-11 sm:min-h-10 rounded-lg bg-brand-gradient text-white text-xs font-bold shadow-brand-glow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                )}
              >
                {submitting ? 'Registrando...' : 'Confirmar pago'}
              </button>
            </div>
          </div>
        </form>
      </div>

      {quickCreateOpen && (
        <AccountModal
          onClose={() => setQuickCreateOpen(null)}
          initialName={quickCreateOpen.initialName}
          initialType={quickCreateOpen.initialType}
          initialIsCashOrBank={quickCreateOpen.isCashOrBank}
          parentCandidates={accounts}
          onSuccess={async (created) => {
            try {
              const summaryRes = await api.accounts.summary();
              const fresh = extractAccountsList(summaryRes, accounts);
              onAccountsChanged?.(fresh);
            } catch {
              // ignore refresh error
            }
            if (created?.id) {
              quickCreateOpen.onCreated(created.id);
            }
            setQuickCreateOpen(null);
          }}
        />
      )}
    </div>
  );
}
