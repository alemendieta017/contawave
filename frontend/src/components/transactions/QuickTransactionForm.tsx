'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, Loader2 } from 'lucide-react';
import {
  QuickOperationType,
  AccountType,
  addMonthsToPeriod,
  buildCreditCardInstallmentSchedule,
  computeCycleDatesForPeriod,
  CREDIT_CARD_BALANCE_TOLERANCE,
  formatStatementPeriodLabel,
  roundCreditCardMoney,
  type CreateCreditCardInstallmentPlanRequest,
  type CreateTransactionRequest,
  type CreditCardListItemDto,
} from '@sistema-contable/shared';
import AccountPickerSheet from './AccountPickerSheet';
import type { AccountOption } from '../../types/account';
import { cn, formatCurrency, resolveCurrencyInfo, type CurrencyInfo } from '../../lib/utils';
import { MoneyInput } from '../ui/MoneyInput';
import type { QuickTransactionFormValues } from './index';

export interface QuickTransactionFormProps {
  accounts: AccountOption[];
  baseCurrency?: CurrencyInfo;
  initialValues?: Partial<QuickTransactionFormValues>;
  isEditMode?: boolean;
  creditCards?: CreditCardListItemDto[];
  initialInstallmentMode?: boolean;
  onSubmit: (payload: CreateTransactionRequest) => Promise<void>;
  onSubmitInstallmentPlan?: (
    creditCardId: string,
    payload: CreateCreditCardInstallmentPlanRequest,
  ) => Promise<void>;
  onCancel: () => void;
  loading: boolean;
  onQuickCreateAccount?: (
    initialName: string,
    targetField: 'primary' | 'secondary',
    suggestedType?: AccountType,
  ) => void;
  className?: string;
}

const getLocalDateString = (): string => {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export function QuickTransactionForm({
  accounts,
  baseCurrency = { code: 'PYG', symbol: '₲', decimalPlaces: 0 },
  initialValues,
  isEditMode = false,
  creditCards = [],
  initialInstallmentMode = false,
  onSubmit,
  onSubmitInstallmentPlan,
  onCancel,
  loading = false,
  onQuickCreateAccount,
  className,
}: QuickTransactionFormProps) {
  // Form field states
  const [operationType, setOperationType] = useState<QuickOperationType>(
    initialValues?.operationType || QuickOperationType.EXPENSE,
  );
  const [accountingDate, setAccountingDate] = useState<string>(
    initialValues?.accountingDate || getLocalDateString(),
  );
  const [primaryAccountId, setPrimaryAccountId] = useState<string>(
    initialValues?.primaryAccountId || '',
  );
  const [secondaryAccountId, setSecondaryAccountId] = useState<string>(
    initialValues?.secondaryAccountId || '',
  );
  const [amount, setAmount] = useState<number | string>(
    initialValues?.amount !== undefined ? initialValues.amount : '',
  );
  const [description, setDescription] = useState<string>(initialValues?.description || '');

  // Credit card installments state (A1)
  const [installmentsCount, setInstallmentsCount] = useState<number>(
    initialInstallmentMode ? 3 : 1,
  );
  const [firstStatementPeriod, setFirstStatementPeriod] = useState<string>('');
  const [withInterest, setWithInterest] = useState<boolean>(false);
  const [interestInputMode, setInterestInputMode] = useState<'PMT' | 'RATE'>('PMT');
  const [annualRateInput, setAnnualRateInput] = useState<string>('');
  const [totalInstallmentAmount, setTotalInstallmentAmount] = useState<number | string>('');
  const [interestExpenseAccountId, setInterestExpenseAccountId] = useState<string>('');
  const [showInstallmentPreview, setShowInstallmentPreview] = useState<boolean>(false);

  // Validation error states
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync initial values if they change
  useEffect(() => {
    if (initialValues) {
      if (initialValues.operationType !== undefined) {
        setOperationType(initialValues.operationType);
      }
      if (initialValues.accountingDate !== undefined) {
        setAccountingDate(initialValues.accountingDate);
      }
      if (initialValues.primaryAccountId !== undefined) {
        setPrimaryAccountId(initialValues.primaryAccountId);
      }
      if (initialValues.secondaryAccountId !== undefined) {
        setSecondaryAccountId(initialValues.secondaryAccountId);
      }
      if (initialValues.amount !== undefined) {
        setAmount(initialValues.amount);
      }
      if (initialValues.description !== undefined) {
        setDescription(initialValues.description);
      }
    }
  }, [initialValues]);

  // Dynamic field labels and placeholders based on operation type
  const getPrimaryConfig = () => {
    switch (operationType) {
      case QuickOperationType.EXPENSE:
        return {
          label: 'Cuenta de Pago',
          placeholder: 'Seleccionar cuenta de pago (Caja, Banco)...',
        };
      case QuickOperationType.INCOME:
        return {
          label: 'Cuenta de Depósito',
          placeholder: 'Seleccionar cuenta de depósito...',
        };
      case QuickOperationType.TRANSFER:
        return {
          label: 'Cuenta Origen',
          placeholder: 'Seleccionar cuenta origen (donde sale el dinero)...',
        };
    }
  };

  const getSecondaryConfig = () => {
    switch (operationType) {
      case QuickOperationType.EXPENSE:
        return {
          label: 'Categoría de Gasto',
          placeholder: 'Seleccionar categoría de gasto...',
        };
      case QuickOperationType.INCOME:
        return {
          label: 'Categoría de Ingreso',
          placeholder: 'Seleccionar categoría de ingreso...',
        };
      case QuickOperationType.TRANSFER:
        return {
          label: 'Cuenta Destino',
          placeholder: 'Seleccionar cuenta destino (donde entra el dinero)...',
        };
    }
  };

  const clearFieldError = (fieldName: string) => {
    if (errors[fieldName]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[fieldName];
        return next;
      });
    }
  };

  const handleOperationTypeChange = (newType: QuickOperationType) => {
    if (loading || isSubmitting) return;
    setOperationType(newType);
    setErrors({});

    // Clean up incompatible accounts when switching operation mode
    const selectedSecondary = accounts.find((a) => a.id === secondaryAccountId);
    if (selectedSecondary) {
      if (
        newType === QuickOperationType.EXPENSE &&
        selectedSecondary.type !== AccountType.EXPENSE
      ) {
        setSecondaryAccountId('');
      } else if (
        newType === QuickOperationType.INCOME &&
        selectedSecondary.type !== AccountType.INCOME
      ) {
        setSecondaryAccountId('');
      } else if (
        newType === QuickOperationType.TRANSFER &&
        selectedSecondary.type !== AccountType.ASSET &&
        selectedSecondary.type !== AccountType.LIABILITY &&
        !selectedSecondary.isCashOrBank
      ) {
        setSecondaryAccountId('');
      }
    }

    const selectedPrimary = accounts.find((a) => a.id === primaryAccountId);
    if (selectedPrimary) {
      if (
        selectedPrimary.type !== AccountType.ASSET &&
        selectedPrimary.type !== AccountType.LIABILITY &&
        !selectedPrimary.isCashOrBank
      ) {
        setPrimaryAccountId('');
      }
    }

    // In transfer mode, origin and destination cannot be the same
    if (
      newType === QuickOperationType.TRANSFER &&
      primaryAccountId &&
      secondaryAccountId &&
      primaryAccountId === secondaryAccountId
    ) {
      setSecondaryAccountId('');
    }
  };

  const primaryAccount = useMemo(
    () => accounts.find((a) => a.id === primaryAccountId),
    [accounts, primaryAccountId],
  );
  const secondaryAccount = useMemo(
    () => accounts.find((a) => a.id === secondaryAccountId),
    [accounts, secondaryAccountId],
  );

  const selectedCreditCard = useMemo(() => {
    if (!primaryAccount || primaryAccount.controlType !== 'CREDIT_CARD') return null;
    return (
      creditCards.find(
        (c) =>
          c.liabilityAccountId === primaryAccount.id || c.id === primaryAccount.linkedCreditCardId,
      ) || null
    );
  }, [primaryAccount, creditCards]);

  const isCreditCardExpense =
    !isEditMode &&
    operationType === QuickOperationType.EXPENSE &&
    primaryAccount?.controlType === 'CREDIT_CARD' &&
    Boolean(selectedCreditCard || primaryAccount.linkedCreditCardId);

  const resolvedCardId = selectedCreditCard?.id || primaryAccount?.linkedCreditCardId || null;

  const activeCurrency: CurrencyInfo = useMemo(() => {
    if (primaryAccount?.currencyCode) {
      return {
        code: primaryAccount.currencyCode,
        symbol: primaryAccount.currencySymbol,
        decimalPlaces: primaryAccount.decimalPlaces,
      };
    }
    return baseCurrency;
  }, [primaryAccount, baseCurrency]);

  const upcomingCardPeriods = useMemo(() => {
    const baseMonth = (accountingDate || getLocalDateString()).substring(0, 7);
    const closingDay = selectedCreditCard?.defaultClosingDay ?? 24;
    const dueDay = selectedCreditCard?.defaultDueDay ?? 10;
    const baseDates = computeCycleDatesForPeriod(baseMonth, closingDay, dueDay);
    const currentCyclePeriod =
      accountingDate <= baseDates.closingDate ? baseMonth : addMonthsToPeriod(baseMonth, 1);

    return [0, 1, 2, 3].map((offset) => {
      const p = addMonthsToPeriod(currentCyclePeriod, offset);
      const label = formatStatementPeriodLabel(p);
      const suffix =
        offset === 0
          ? 'Extracto actual (sin gracia)'
          : offset === 1
            ? 'Próximo extracto (+30 días)'
            : `+${offset * 30} días`;
      return { period: p, label: `${label} · ${suffix}` };
    });
  }, [accountingDate, selectedCreditCard]);

  useEffect(() => {
    if (
      upcomingCardPeriods.length > 0 &&
      (!firstStatementPeriod ||
        !upcomingCardPeriods.some((opt) => opt.period === firstStatementPeriod))
    ) {
      setFirstStatementPeriod(upcomingCardPeriods[0].period);
    }
  }, [upcomingCardPeriods, firstStatementPeriod]);

  useEffect(() => {
    if (!interestExpenseAccountId && accounts.length > 0) {
      const defaultExp =
        accounts.find(
          (a) =>
            a.status !== 'INACTIVE' &&
            a.type === AccountType.EXPENSE &&
            !a.isCashOrBank &&
            !a.isControlAccount &&
            a.name.toLowerCase().includes('intereses y cargos'),
        ) ||
        accounts.find(
          (a) =>
            a.status !== 'INACTIVE' &&
            a.type === AccountType.EXPENSE &&
            !a.isCashOrBank &&
            !a.isControlAccount &&
            a.name.toLowerCase().includes('interes'),
        );
      if (defaultExp) {
        setInterestExpenseAccountId(defaultExp.id);
      }
    }
  }, [accounts, interestExpenseAccountId]);

  const validateForm = useCallback((): boolean => {
    const newErrors: Record<string, string> = {};

    if (!accountingDate.trim()) {
      newErrors.accountingDate = 'La fecha es obligatoria';
    }

    if (!primaryAccountId) {
      switch (operationType) {
        case QuickOperationType.EXPENSE:
          newErrors.primaryAccountId = 'Seleccione una cuenta de pago';
          break;
        case QuickOperationType.INCOME:
          newErrors.primaryAccountId = 'Seleccione una cuenta de depósito';
          break;
        case QuickOperationType.TRANSFER:
          newErrors.primaryAccountId = 'Seleccione una cuenta de origen';
          break;
      }
    }

    if (!secondaryAccountId) {
      switch (operationType) {
        case QuickOperationType.EXPENSE:
          newErrors.secondaryAccountId = 'Seleccione una categoría de gasto';
          break;
        case QuickOperationType.INCOME:
          newErrors.secondaryAccountId = 'Seleccione una categoría de ingreso';
          break;
        case QuickOperationType.TRANSFER:
          newErrors.secondaryAccountId = 'Seleccione una cuenta de destino';
          break;
      }
    }

    if (
      operationType === QuickOperationType.TRANSFER &&
      primaryAccountId &&
      secondaryAccountId &&
      primaryAccountId === secondaryAccountId
    ) {
      newErrors.secondaryAccountId = 'Las cuentas de origen y destino no pueden ser iguales';
    }

    const numericAmount = Number(amount);
    if (amount === '' || isNaN(numericAmount) || numericAmount <= 0) {
      newErrors.amount = 'El monto debe ser mayor a 0';
    }

    if (!description.trim()) {
      newErrors.description = 'El concepto es obligatorio';
    }

    if (isCreditCardExpense && installmentsCount > 1) {
      if (!Number.isInteger(installmentsCount) || installmentsCount < 2) {
        newErrors.installmentsCount = 'La cantidad de cuotas debe ser mayor o igual a 2';
      }
      if (withInterest) {
        if (interestInputMode === 'PMT') {
          const totInst = Number(totalInstallmentAmount);
          const avgCap = numericAmount / installmentsCount;
          if (!totalInstallmentAmount || isNaN(totInst) || totInst <= 0) {
            newErrors.installmentInterest = 'Ingresa el valor de cuota aprox.';
          } else if (numericAmount > 0 && totInst + CREDIT_CARD_BALANCE_TOLERANCE < avgCap) {
            newErrors.installmentInterest =
              'La cuota con interés no puede ser menor al capital por cuota';
          }
        } else {
          const rateNum = Number(annualRateInput || 0);
          if (isNaN(rateNum) || rateNum < 0) {
            newErrors.installmentInterest = 'La tasa anual no puede ser negativa';
          }
        }
      }
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [
    accountingDate,
    primaryAccountId,
    secondaryAccountId,
    operationType,
    amount,
    description,
    isCreditCardExpense,
    installmentsCount,
    withInterest,
    interestInputMode,
    totalInstallmentAmount,
    annualRateInput,
  ]);

  const handleSubmit = useCallback(
    async (e?: React.FormEvent) => {
      if (e) {
        e.preventDefault();
      }

      if (loading || isSubmitting) return;

      if (!validateForm()) {
        return;
      }

      const numericAmount = Number(amount);

      if (
        isCreditCardExpense &&
        installmentsCount > 1 &&
        resolvedCardId &&
        onSubmitInstallmentPlan
      ) {
        const decimals = activeCurrency?.decimalPlaces ?? 0;
        const effectiveFirstPeriod =
          firstStatementPeriod || upcomingCardPeriods[0]?.period || accountingDate.substring(0, 7);
        const computedPlan = buildCreditCardInstallmentSchedule({
          installmentsCount,
          startInstallmentNumber: 1,
          firstStatementPeriod: effectiveFirstPeriod,
          defaultClosingDay: selectedCreditCard?.defaultClosingDay ?? 20,
          defaultDueDay: selectedCreditCard?.defaultDueDay ?? 5,
          decimalPlaces: decimals,
          baseInput: 'CAPITAL',
          capitalAmount: roundCreditCardMoney(numericAmount, decimals),
          hasInterest: withInterest,
          extraKnowledge: withInterest ? interestInputMode : undefined,
          annualRate: Number(annualRateInput || 0),
          installmentAmount: Number(totalInstallmentAmount || 0),
        });
        const planPayload: CreateCreditCardInstallmentPlanRequest = {
          description: description.trim(),
          purchaseDate: accountingDate,
          categoryAccountId: secondaryAccountId,
          interestExpenseAccountId: withInterest ? interestExpenseAccountId || null : null,
          totalCapital: roundCreditCardMoney(numericAmount, decimals),
          startInstallmentNumber: 1,
          installmentsCount,
          firstStatementPeriod: effectiveFirstPeriod,
          withInterest,
          interestInputMode: 'PER_INSTALLMENT',
          interestAmountPerInstallment: 0,
          isPreexisting: false,
          reclassifyFromOpeningBalance: false,
          installments: computedPlan.rows.map((r) => ({
            installmentNumber: r.installmentNumber,
            targetStatementPeriod: r.targetStatementPeriod,
            principalAmount: r.principalAmount,
            interestAmount: r.interestAmount,
          })),
        };

        setIsSubmitting(true);
        try {
          await onSubmitInstallmentPlan(resolvedCardId, planPayload);
        } catch {
          // Error feedback is handled by parent container
        } finally {
          setIsSubmitting(false);
        }
        return;
      }

      const primaryRate =
        primaryAccount?.rateToBase && primaryAccount.rateToBase > 0 ? primaryAccount.rateToBase : 1;
      const secondaryRate =
        secondaryAccount?.rateToBase && secondaryAccount.rateToBase > 0
          ? secondaryAccount.rateToBase
          : 1;
      const counterpartAmount =
        primaryRate !== secondaryRate
          ? Number(
              ((numericAmount * primaryRate) / secondaryRate).toFixed(
                secondaryRate === 1 ? (secondaryAccount?.decimalPlaces ?? 0) : 4,
              ),
            )
          : numericAmount;

      let entries: CreateTransactionRequest['entries'];

      if (operationType === QuickOperationType.EXPENSE) {
        // Expense: DEBIT expense category, CREDIT payment account
        entries = [
          {
            accountId: secondaryAccountId,
            entryType: 'DEBIT',
            amount: counterpartAmount,
          },
          {
            accountId: primaryAccountId,
            entryType: 'CREDIT',
            amount: numericAmount,
          },
        ];
      } else if (operationType === QuickOperationType.INCOME) {
        // Income: DEBIT deposit account, CREDIT income category
        entries = [
          {
            accountId: primaryAccountId,
            entryType: 'DEBIT',
            amount: numericAmount,
          },
          {
            accountId: secondaryAccountId,
            entryType: 'CREDIT',
            amount: counterpartAmount,
          },
        ];
      } else {
        // Transfer: DEBIT destination account, CREDIT source account
        entries = [
          {
            accountId: secondaryAccountId,
            entryType: 'DEBIT',
            amount: counterpartAmount,
          },
          {
            accountId: primaryAccountId,
            entryType: 'CREDIT',
            amount: numericAmount,
          },
        ];
      }

      const payload: CreateTransactionRequest = {
        accountingDate,
        description: description.trim(),
        entries,
      };

      setIsSubmitting(true);
      try {
        await onSubmit(payload);
      } catch {
        // Error feedback is handled by parent container
      } finally {
        setIsSubmitting(false);
      }
    },
    [
      loading,
      isSubmitting,
      validateForm,
      amount,
      isCreditCardExpense,
      installmentsCount,
      resolvedCardId,
      onSubmitInstallmentPlan,
      activeCurrency,
      description,
      accountingDate,
      secondaryAccountId,
      withInterest,
      interestExpenseAccountId,
      firstStatementPeriod,
      upcomingCardPeriods,
      interestInputMode,
      annualRateInput,
      totalInstallmentAmount,
      selectedCreditCard,
      primaryAccount,
      secondaryAccount,
      operationType,
      primaryAccountId,
      onSubmit,
    ],
  );

  // Global Ctrl+Enter / Cmd+Enter submission shortcut
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleSubmit();
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [handleSubmit]);

  const { decimalPlaces: activeDecimalPlaces } = resolveCurrencyInfo(activeCurrency);
  const isZeroDecimal = activeDecimalPlaces === 0;
  const primaryConfig = getPrimaryConfig();
  const secondaryConfig = getSecondaryConfig();
  const numericAmountValue = Number(amount) || 0;
  const primaryRateForPreview =
    primaryAccount?.rateToBase && primaryAccount.rateToBase > 0 ? primaryAccount.rateToBase : 1;
  const secondaryRateForPreview =
    secondaryAccount?.rateToBase && secondaryAccount.rateToBase > 0
      ? secondaryAccount.rateToBase
      : 1;
  const showCrossCurrencyHint =
    numericAmountValue > 0 &&
    primaryAccount &&
    secondaryAccount &&
    primaryAccount.currencyCode &&
    secondaryAccount.currencyCode &&
    primaryAccount.currencyCode !== secondaryAccount.currencyCode;
  const convertedPreviewAmount =
    showCrossCurrencyHint && secondaryRateForPreview > 0
      ? (numericAmountValue * primaryRateForPreview) / secondaryRateForPreview
      : 0;

  const computedSchedule = useMemo(() => {
    if (installmentsCount <= 1 || numericAmountValue <= 0) {
      return null;
    }
    const decimals = activeCurrency?.decimalPlaces ?? 0;
    return buildCreditCardInstallmentSchedule({
      installmentsCount,
      startInstallmentNumber: 1,
      firstStatementPeriod:
        firstStatementPeriod || upcomingCardPeriods[0]?.period || accountingDate.substring(0, 7),
      defaultClosingDay: selectedCreditCard?.defaultClosingDay ?? 20,
      defaultDueDay: selectedCreditCard?.defaultDueDay ?? 5,
      decimalPlaces: decimals,
      baseInput: 'CAPITAL',
      capitalAmount: roundCreditCardMoney(numericAmountValue, decimals),
      hasInterest: withInterest,
      extraKnowledge: withInterest ? interestInputMode : undefined,
      annualRate: Number(annualRateInput || 0),
      installmentAmount: Number(totalInstallmentAmount || 0),
    });
  }, [
    installmentsCount,
    numericAmountValue,
    activeCurrency?.decimalPlaces,
    firstStatementPeriod,
    upcomingCardPeriods,
    accountingDate,
    selectedCreditCard,
    withInterest,
    interestInputMode,
    annualRateInput,
    totalInstallmentAmount,
  ]);
  const previewInstallmentTotal = computedSchedule?.rows[0]?.totalAmount ?? 0;

  return (
    <form
      onSubmit={handleSubmit}
      className={cn('space-y-6 text-slate-800 dark:text-slate-100', className)}
      noValidate
    >
      {/* 1. Operation Template Selector (Responsive 3-Column / Grid) */}
      <div className="flex flex-col gap-2">
        <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
          Tipo de Movimiento
        </label>

        <div
          role="group"
          aria-label="Tipo de Operación Rápida"
          className="grid grid-cols-3 gap-2 sm:gap-3"
        >
          {/* Egreso (Expense) */}
          <button
            type="button"
            aria-label="Egreso (Gasto)"
            aria-pressed={operationType === QuickOperationType.EXPENSE}
            disabled={loading}
            onClick={() => handleOperationTypeChange(QuickOperationType.EXPENSE)}
            className={cn(
              'group relative flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-2 sm:gap-2.5 py-2.5 px-3 rounded-xl border text-xs transition-all duration-200 select-none min-h-[44px] text-left cursor-pointer active:scale-[0.98]',
              operationType === QuickOperationType.EXPENSE
                ? 'bg-rose-50/80 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800/60 shadow-2xs font-semibold'
                : 'bg-white dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/70 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 font-medium',
              loading && 'opacity-60 cursor-not-allowed pointer-events-none',
            )}
          >
            <span
              className={cn(
                'w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0',
                operationType === QuickOperationType.EXPENSE
                  ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-rose-50 group-hover:text-rose-600 dark:group-hover:bg-rose-950/40 dark:group-hover:text-rose-400',
              )}
            >
              <ArrowDownLeft className="w-4 h-4" />
            </span>
            <div className="flex flex-col min-w-0">
              <span className="text-xs sm:text-sm font-medium truncate">Egreso</span>
            </div>
          </button>

          {/* Ingreso (Income) */}
          <button
            type="button"
            aria-pressed={operationType === QuickOperationType.INCOME}
            disabled={loading}
            onClick={() => handleOperationTypeChange(QuickOperationType.INCOME)}
            className={cn(
              'group relative flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-2 sm:gap-2.5 py-2.5 px-3 rounded-xl border text-xs transition-all duration-200 select-none min-h-[44px] text-left cursor-pointer active:scale-[0.98]',
              operationType === QuickOperationType.INCOME
                ? 'bg-emerald-50/80 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/60 shadow-2xs font-semibold'
                : 'bg-white dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/70 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 font-medium',
              loading && 'opacity-60 cursor-not-allowed pointer-events-none',
            )}
          >
            <span
              className={cn(
                'w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0',
                operationType === QuickOperationType.INCOME
                  ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-emerald-50 group-hover:text-emerald-600 dark:group-hover:bg-emerald-950/40 dark:group-hover:text-emerald-400',
              )}
            >
              <ArrowUpRight className="w-4 h-4" />
            </span>
            <div className="flex flex-col min-w-0">
              <span className="text-xs sm:text-sm font-medium truncate">Ingreso</span>
            </div>
          </button>

          {/* Transferencia (Transfer) */}
          <button
            type="button"
            aria-pressed={operationType === QuickOperationType.TRANSFER}
            disabled={loading}
            onClick={() => handleOperationTypeChange(QuickOperationType.TRANSFER)}
            className={cn(
              'group relative flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-2 sm:gap-2.5 py-2.5 px-3 rounded-xl border text-xs transition-all duration-200 select-none min-h-[44px] text-left cursor-pointer active:scale-[0.98]',
              operationType === QuickOperationType.TRANSFER
                ? 'bg-indigo-50/80 text-indigo-700 border-indigo-200 dark:bg-indigo-950/30 dark:text-indigo-300 dark:border-indigo-800/60 shadow-2xs font-semibold'
                : 'bg-white dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/70 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 font-medium',
              loading && 'opacity-60 cursor-not-allowed pointer-events-none',
            )}
          >
            <span
              className={cn(
                'w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0',
                operationType === QuickOperationType.TRANSFER
                  ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-indigo-50 group-hover:text-indigo-600 dark:group-hover:bg-indigo-950/40 dark:group-hover:text-indigo-400',
              )}
            >
              <ArrowLeftRight className="w-4 h-4" />
            </span>
            <div className="flex flex-col min-w-0">
              <span className="text-xs sm:text-sm font-medium truncate">Transferencia</span>
            </div>
          </button>
        </div>
      </div>

      {/* 2. 5-Step Sequential Form Fields */}
      <div className="space-y-4 pt-1">
        {/* Step 1: Fecha (accountingDate) */}
        <div data-step="1-date" className="flex flex-col gap-1.5">
          <label
            htmlFor="quick-accounting-date"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Fecha
          </label>
          <input
            id="quick-accounting-date"
            name="accountingDate"
            type="date"
            required
            disabled={loading}
            value={accountingDate}
            onChange={(e) => {
              setAccountingDate(e.target.value);
              clearFieldError('accountingDate');
            }}
            className={cn(
              'w-full bg-slate-50/70 dark:bg-slate-800/80 border rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-200 outline-none transition-all duration-200',
              errors.accountingDate
                ? 'border-rose-500 dark:border-rose-500/80 focus:ring-4 focus:ring-rose-500/15'
                : 'border-slate-200 dark:border-slate-700/70 focus:bg-white dark:focus:bg-slate-800 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 shadow-xs',
              loading && 'opacity-50 cursor-not-allowed bg-slate-100 dark:bg-slate-900',
            )}
          />
          {errors.accountingDate && (
            <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {errors.accountingDate}
            </p>
          )}
        </div>

        {/* Step 2: Primary Account */}
        <div data-step="2-primary-account" className="flex flex-col gap-1">
          <AccountPickerSheet
            accounts={accounts}
            selectedAccountId={primaryAccountId}
            onSelect={(acc) => {
              setPrimaryAccountId(acc.id);
              clearFieldError('primaryAccountId');
              clearFieldError('secondaryAccountId');
            }}
            filterMode="PAYMENT_ACCOUNTS"
            label={primaryConfig.label}
            placeholder={primaryConfig.placeholder}
            baseCurrency={baseCurrency}
            onQuickCreateAccount={
              onQuickCreateAccount
                ? (name, suggestedType) =>
                    onQuickCreateAccount(name, 'primary', suggestedType || AccountType.ASSET)
                : undefined
            }
            error={errors.primaryAccountId}
            disabled={loading}
          />
        </div>

        {/* Step 3: Secondary Account */}
        <div data-step="3-secondary-account" className="flex flex-col gap-1">
          <AccountPickerSheet
            accounts={accounts}
            selectedAccountId={secondaryAccountId}
            onSelect={(acc) => {
              setSecondaryAccountId(acc.id);
              clearFieldError('secondaryAccountId');
            }}
            filterMode={
              operationType === QuickOperationType.EXPENSE
                ? 'EXPENSES'
                : operationType === QuickOperationType.INCOME
                  ? 'INCOMES'
                  : 'PAYMENT_ACCOUNTS'
            }
            label={secondaryConfig.label}
            placeholder={secondaryConfig.placeholder}
            baseCurrency={baseCurrency}
            onQuickCreateAccount={
              onQuickCreateAccount
                ? (name, suggestedType) =>
                    onQuickCreateAccount(
                      name,
                      'secondary',
                      suggestedType ||
                        (operationType === QuickOperationType.EXPENSE
                          ? AccountType.EXPENSE
                          : operationType === QuickOperationType.INCOME
                            ? AccountType.INCOME
                            : AccountType.ASSET),
                    )
                : undefined
            }
            error={errors.secondaryAccountId}
            disabled={loading}
          />
        </div>

        {/* Step 4: Monto (amount) */}
        <div data-step="4-amount" className="flex flex-col gap-1.5">
          <label
            htmlFor="quick-amount"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Monto
          </label>
          <div className="relative flex items-center group">
            <span className="absolute left-3.5 text-xs sm:text-sm font-semibold text-slate-400 dark:text-slate-500 pointer-events-none select-none">
              {activeCurrency?.symbol || '$'}
            </span>
            <MoneyInput
              id="quick-amount"
              name="amount"
              decimalPlaces={activeDecimalPlaces}
              disabled={loading}
              value={amount}
              onFocus={(e) => e.target.select()}
              onValueChange={(raw) => {
                setAmount(raw === '' ? '' : raw);
                clearFieldError('amount');
              }}
              placeholder={isZeroDecimal ? '0' : '0,00'}
              className={cn(
                'w-full bg-slate-50/70 dark:bg-slate-800/80 border rounded-xl pl-12 pr-3.5 py-2.5 text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-50 outline-none transition-all duration-200',
                errors.amount
                  ? 'border-rose-500 dark:border-rose-500/80 focus:ring-4 focus:ring-rose-500/15 bg-rose-50/20'
                  : 'border-slate-200 dark:border-slate-700/70 focus:bg-white dark:focus:bg-slate-800 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 shadow-xs',
                loading && 'opacity-50 cursor-not-allowed bg-slate-100 dark:bg-slate-900',
              )}
            />
          </div>
          {showCrossCurrencyHint && secondaryAccount && (
            <p className="text-xs text-muted-foreground tabular-nums">
              Equivale a{' '}
              <span className="font-semibold text-foreground">
                {formatCurrency(convertedPreviewAmount, {
                  code: secondaryAccount.currencyCode,
                  symbol: secondaryAccount.currencySymbol,
                  decimalPlaces: secondaryAccount.decimalPlaces,
                })}
              </span>{' '}
              en {secondaryAccount.name}.
            </p>
          )}
          {errors.amount && (
            <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {errors.amount}
            </p>
          )}
        </div>

        {/* Step 5: Concepto (description) */}
        <div data-step="5-description" className="flex flex-col gap-1.5">
          <label
            htmlFor="quick-description"
            className="block text-xs font-semibold text-slate-700 dark:text-slate-300"
          >
            Concepto
          </label>
          <input
            id="quick-description"
            name="description"
            type="text"
            disabled={loading}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              clearFieldError('description');
            }}
            placeholder="Ej. Pago de combustible utilitario, cobro de factura #102..."
            className={cn(
              'w-full bg-slate-50/70 dark:bg-slate-800/80 border rounded-xl px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-medium outline-none transition-all duration-200 placeholder-slate-400',
              errors.description
                ? 'border-rose-500 dark:border-rose-500/80 focus:ring-4 focus:ring-rose-500/15'
                : 'border-slate-200 dark:border-slate-700/70 focus:bg-white dark:focus:bg-slate-800 focus:border-indigo-500 focus:ring-4 focus:ring-indigo-500/15 shadow-xs',
              loading && 'opacity-50 cursor-not-allowed bg-slate-100 dark:bg-slate-900',
            )}
          />
          {errors.description && (
            <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
              {errors.description}
            </p>
          )}
        </div>

        {/* Dynamic Credit Card Installments Panel */}
        {isCreditCardExpense && (
          <div
            data-testid="credit-card-installments-panel"
            className="rounded-xl border border-border bg-card-tint/50 dark:bg-slate-900/50 p-4 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Forma de pago con tarjeta</h3>
                <p className="text-xs text-muted-foreground">
                  Elige si la compra entra en 1 pago o financiada en cuotas con tu tarjeta.
                </p>
              </div>
              {selectedCreditCard && selectedCreditCard.availableCredit !== null && (
                <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                  Línea disponible:{' '}
                  <strong className="text-foreground">
                    {formatCurrency(selectedCreditCard.availableCredit, activeCurrency)}
                  </strong>
                </span>
              )}
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-foreground">
                Cantidad de pagos
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {[1, 2, 3, 6, 12, 18, 24].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => {
                      setInstallmentsCount(n);
                      clearFieldError('installmentsCount');
                    }}
                    className={cn(
                      'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      installmentsCount === n
                        ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                        : 'bg-card text-foreground border-border hover:bg-muted',
                    )}
                  >
                    {n === 1 ? 'En 1 pago' : `${n} cuotas`}
                  </button>
                ))}
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={60}
                    aria-label="Cantidad personalizada de cuotas"
                    value={installmentsCount}
                    onChange={(e) => {
                      const val = Math.min(
                        60,
                        Math.max(1, Math.floor(Number(e.target.value) || 1)),
                      );
                      setInstallmentsCount(val);
                      clearFieldError('installmentsCount');
                    }}
                    className="w-20 min-h-11 rounded-lg border border-border bg-card px-2.5 py-2 text-xs font-semibold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <span className="text-xs text-muted-foreground">cuotas</span>
                </div>
              </div>
              {errors.installmentsCount && (
                <p className="text-xs font-medium text-destructive">{errors.installmentsCount}</p>
              )}
            </div>

            {installmentsCount > 1 && (
              <div className="space-y-4 pt-2 border-t border-border/70">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="cc-first-period"
                      className="block text-xs font-semibold text-foreground"
                    >
                      Primera cuota en
                    </label>
                    <select
                      id="cc-first-period"
                      value={firstStatementPeriod}
                      onChange={(e) => setFirstStatementPeriod(e.target.value)}
                      className="w-full min-h-11 rounded-lg border border-border bg-card px-3 py-2 text-xs font-medium text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {upcomingCardPeriods.map((opt) => (
                        <option key={opt.period} value={opt.period}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-xs font-semibold text-foreground">
                      Modalidad de interés
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setWithInterest(false);
                          clearFieldError('installmentInterest');
                        }}
                        className={cn(
                          'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          !withInterest
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                            : 'bg-card text-foreground border-border hover:bg-muted',
                        )}
                      >
                        Sin interés
                      </button>
                      <button
                        type="button"
                        onClick={() => setWithInterest(true)}
                        className={cn(
                          'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          withInterest
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                            : 'bg-card text-foreground border-border hover:bg-muted',
                        )}
                      >
                        Con interés
                      </button>
                    </div>
                  </div>
                </div>

                {withInterest && (
                  <div className="space-y-3 rounded-lg border border-border/70 bg-card p-3">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setInterestInputMode('PMT');
                          clearFieldError('installmentInterest');
                        }}
                        className={cn(
                          'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          interestInputMode === 'PMT'
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                            : 'bg-card text-muted-foreground border-border hover:bg-muted',
                        )}
                      >
                        Valor de cuota aprox.
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setInterestInputMode('RATE');
                          clearFieldError('installmentInterest');
                        }}
                        className={cn(
                          'min-h-11 px-3 py-2 rounded-lg text-xs font-semibold border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          interestInputMode === 'RATE'
                            ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                            : 'bg-card text-muted-foreground border-border hover:bg-muted',
                        )}
                      >
                        Tasa anual aprox. (%)
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {interestInputMode === 'PMT' ? (
                        <div className="space-y-1">
                          <label
                            htmlFor="cc-total-installment-amount"
                            className="block text-xs font-semibold text-foreground"
                          >
                            Valor de cuota aprox. ({activeCurrency?.symbol})
                          </label>
                          <MoneyInput
                            id="cc-total-installment-amount"
                            decimalPlaces={activeDecimalPlaces}
                            value={totalInstallmentAmount}
                            onValueChange={(raw) => {
                              setTotalInstallmentAmount(raw === '' ? '' : raw);
                              clearFieldError('installmentInterest');
                            }}
                            placeholder={isZeroDecimal ? '0' : '0,00'}
                            className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <label
                            htmlFor="cc-annual-rate"
                            className="block text-xs font-semibold text-foreground"
                          >
                            Tasa anual aprox. (%)
                          </label>
                          <input
                            id="cc-annual-rate"
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="0.01"
                            value={annualRateInput}
                            onChange={(e) => {
                              setAnnualRateInput(e.target.value);
                              clearFieldError('installmentInterest');
                            }}
                            placeholder="Ej. 24"
                            className="w-full min-h-11 rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          />
                        </div>
                      )}

                      <AccountPickerSheet
                        accounts={accounts}
                        selectedAccountId={interestExpenseAccountId}
                        onSelect={(acc) => setInterestExpenseAccountId(acc.id)}
                        filterMode="EXPENSES"
                        prioritizeFinancialExpenses={true}
                        label="Categoría de interés (opcional)"
                        placeholder="Intereses y Cargos Financieros"
                        baseCurrency={baseCurrency}
                      />
                    </div>

                    {errors.installmentInterest && (
                      <p className="text-xs font-medium text-destructive">
                        {errors.installmentInterest}
                      </p>
                    )}
                  </div>
                )}

                <div className="rounded-lg bg-card border border-border p-3 text-xs text-muted-foreground space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span>
                      {installmentsCount} cuotas de ~
                      <strong className="text-foreground font-bold tracking-tight tabular-nums">
                        {formatCurrency(previewInstallmentTotal, activeCurrency)}
                      </strong>
                    </span>
                    {computedSchedule && computedSchedule.rows.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowInstallmentPreview((prev) => !prev)}
                        className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                      >
                        {showInstallmentPreview ? 'Ocultar cuotas ▴' : 'Ver cuotas ▾'}
                      </button>
                    )}
                  </div>
                  {showInstallmentPreview && computedSchedule && (
                    <div className="border-t border-border/60 pt-2 space-y-1 max-h-40 overflow-y-auto">
                      {computedSchedule.rows.map((r) => (
                        <div
                          key={r.installmentNumber}
                          className="flex items-center justify-between tabular-nums"
                        >
                          <span>
                            #{r.installmentNumber} ·{' '}
                            {formatStatementPeriodLabel(r.targetStatementPeriod)}
                          </span>
                          <span className="font-semibold text-foreground">
                            {formatCurrency(r.totalAmount, activeCurrency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Consolidated Action Bar */}
      <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
        <div className="hidden sm:flex items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500 font-medium">
          <kbd className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">
            Ctrl
          </kbd>
          <span>+</span>
          <kbd className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px]">
            Enter
          </kbd>
          <span>para guardar rápidamente</span>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
          <button
            type="button"
            disabled={loading || isSubmitting}
            onClick={onCancel}
            className="flex-1 sm:flex-initial px-4 py-2.5 min-h-[44px] text-xs font-bold rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading || isSubmitting}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-6 py-2.5 min-h-[44px] text-xs font-bold rounded-xl text-white bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] transition-all shadow-md shadow-indigo-500/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            {(loading || isSubmitting) && (
              <Loader2 data-testid="loader-icon" className="w-4 h-4 animate-spin" />
            )}
            <span>{loading || isSubmitting ? 'Guardando...' : 'Guardar Transacción'}</span>
          </button>
        </div>
      </div>
    </form>
  );
}

export default QuickTransactionForm;
