'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { ArrowDownLeft, ArrowUpRight, ArrowLeftRight, CreditCard, Loader2 } from 'lucide-react';
import {
  QuickOperationType,
  AccountType,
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
  onSubmit: (payload: CreateTransactionRequest) => Promise<void>;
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

function getPrimaryFieldConfig(operationType: QuickOperationType) {
  const configs: Record<QuickOperationType, { label: string; placeholder: string; error: string }> =
    {
      [QuickOperationType.EXPENSE]: {
        label: 'Cuenta de Pago',
        placeholder: 'Seleccionar cuenta de pago (Caja, Banco)...',
        error: 'Seleccione una cuenta de pago',
      },
      [QuickOperationType.INCOME]: {
        label: 'Cuenta de Depósito',
        placeholder: 'Seleccionar cuenta de depósito...',
        error: 'Seleccione una cuenta de depósito',
      },
      [QuickOperationType.TRANSFER]: {
        label: 'Cuenta Origen',
        placeholder: 'Seleccionar cuenta origen (donde sale el dinero)...',
        error: 'Seleccione una cuenta de origen',
      },
    };
  return configs[operationType];
}

function getSecondaryFieldConfig(operationType: QuickOperationType) {
  const configs: Record<QuickOperationType, { label: string; placeholder: string; error: string }> =
    {
      [QuickOperationType.EXPENSE]: {
        label: 'Categoría de Gasto',
        placeholder: 'Seleccionar categoría de gasto...',
        error: 'Seleccione una categoría de gasto',
      },
      [QuickOperationType.INCOME]: {
        label: 'Categoría de Ingreso',
        placeholder: 'Seleccionar categoría de ingreso...',
        error: 'Seleccione una categoría de ingreso',
      },
      [QuickOperationType.TRANSFER]: {
        label: 'Cuenta Destino',
        placeholder: 'Seleccionar cuenta destino (donde entra el dinero)...',
        error: 'Seleccione una cuenta de destino',
      },
    };
  return configs[operationType];
}

function isSecondaryIncompatibleWithOperation(
  newType: QuickOperationType,
  acc: AccountOption,
): boolean {
  if (newType === QuickOperationType.EXPENSE) return acc.type !== AccountType.EXPENSE;
  if (newType === QuickOperationType.INCOME) return acc.type !== AccountType.INCOME;
  return acc.type !== AccountType.ASSET && acc.type !== AccountType.LIABILITY && !acc.isCashOrBank;
}

function computeCounterpartAmount(
  numericAmount: number,
  primaryAccount: AccountOption | undefined,
  secondaryAccount: AccountOption | undefined,
): number {
  const primaryRate =
    primaryAccount?.rateToBase && primaryAccount.rateToBase > 0 ? primaryAccount.rateToBase : 1;
  const secondaryRate =
    secondaryAccount?.rateToBase && secondaryAccount.rateToBase > 0
      ? secondaryAccount.rateToBase
      : 1;
  if (primaryRate === secondaryRate) return numericAmount;
  const decimals = secondaryRate === 1 ? (secondaryAccount?.decimalPlaces ?? 0) : 4;
  return Number(((numericAmount * primaryRate) / secondaryRate).toFixed(decimals));
}

function buildInstallmentRedirectHref(params: {
  cardId: string | null;
  amount: number | string;
  description: string;
  accountingDate: string;
  secondaryAccountId: string;
}): string {
  if (!params.cardId) return '/credit-cards';
  const qs = new URLSearchParams({ situation: 'NEW_PURCHASE' });
  const numericAmount = Number(params.amount);
  if (params.amount !== '' && Number.isFinite(numericAmount) && numericAmount > 0) {
    qs.set('amount', String(numericAmount));
  }
  if (params.description.trim()) {
    qs.set('description', params.description.trim());
  }
  if (params.accountingDate.trim()) {
    qs.set('date', params.accountingDate.trim());
  }
  if (params.secondaryAccountId) {
    qs.set('expenseAccountId', params.secondaryAccountId);
  }
  return `/credit-cards/${params.cardId}/installments/new?${qs.toString()}`;
}

function resolveHandoffTarget(params: {
  isEditMode: boolean;
  operationType: QuickOperationType;
  primaryAccount: AccountOption | undefined;
  selectedCreditCard: CreditCardListItemDto | null;
  activeCreditCards: CreditCardListItemDto[];
}): { show: boolean; isManaged: boolean; cardId: string | null } {
  if (params.isEditMode || params.operationType !== QuickOperationType.EXPENSE) {
    return { show: false, isManaged: false, cardId: null };
  }
  const acc = params.primaryAccount;
  if (!acc) return { show: false, isManaged: false, cardId: null };
  const isManaged =
    acc.controlType === 'CREDIT_CARD' &&
    Boolean(params.selectedCreditCard || acc.linkedCreditCardId);
  if (isManaged) {
    return {
      show: true,
      isManaged: true,
      cardId: params.selectedCreditCard?.id || acc.linkedCreditCardId || null,
    };
  }
  const lowerName = acc.name.toLowerCase();
  const isGeneric =
    (acc.type === AccountType.LIABILITY && acc.controlType !== 'CREDIT_CARD') ||
    lowerName.includes('tarjeta') ||
    lowerName.includes('card');
  if (!isGeneric) return { show: false, isManaged: false, cardId: null };
  return {
    show: true,
    isManaged: false,
    cardId: params.activeCreditCards.length === 1 ? params.activeCreditCards[0].id : null,
  };
}

const OPERATION_TYPE_OPTIONS = [
  {
    type: QuickOperationType.EXPENSE,
    label: 'Egreso',
    ariaLabel: 'Egreso (Gasto)',
    Icon: ArrowDownLeft,
    activeBtn:
      'bg-rose-50/80 text-rose-700 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800/60 shadow-2xs font-semibold',
    activeIcon: 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300',
    inactiveIcon:
      'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-rose-50 group-hover:text-rose-600 dark:group-hover:bg-rose-950/40 dark:group-hover:text-rose-400',
  },
  {
    type: QuickOperationType.INCOME,
    label: 'Ingreso',
    ariaLabel: undefined,
    Icon: ArrowUpRight,
    activeBtn:
      'bg-emerald-50/80 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/60 shadow-2xs font-semibold',
    activeIcon: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300',
    inactiveIcon:
      'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-emerald-50 group-hover:text-emerald-600 dark:group-hover:bg-emerald-950/40 dark:group-hover:text-emerald-400',
  },
  {
    type: QuickOperationType.TRANSFER,
    label: 'Transferencia',
    ariaLabel: undefined,
    Icon: ArrowLeftRight,
    activeBtn:
      'bg-indigo-50/80 text-indigo-700 border-indigo-200 dark:bg-indigo-950/30 dark:text-indigo-300 dark:border-indigo-800/60 shadow-2xs font-semibold',
    activeIcon: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300',
    inactiveIcon:
      'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-indigo-50 group-hover:text-indigo-600 dark:group-hover:bg-indigo-950/40 dark:group-hover:text-indigo-400',
  },
];

function computeCrossCurrencyPreview(
  numericAmountValue: number,
  primaryAccount: AccountOption | undefined,
  secondaryAccount: AccountOption | undefined,
): { showCrossCurrencyHint: boolean; convertedPreviewAmount: number } {
  const showCrossCurrencyHint = Boolean(
    numericAmountValue > 0 &&
    primaryAccount?.currencyCode &&
    secondaryAccount?.currencyCode &&
    primaryAccount.currencyCode !== secondaryAccount.currencyCode,
  );
  if (!showCrossCurrencyHint) {
    return { showCrossCurrencyHint: false, convertedPreviewAmount: 0 };
  }
  const primaryRate =
    primaryAccount?.rateToBase && primaryAccount.rateToBase > 0 ? primaryAccount.rateToBase : 1;
  const secondaryRate =
    secondaryAccount?.rateToBase && secondaryAccount.rateToBase > 0
      ? secondaryAccount.rateToBase
      : 1;
  return {
    showCrossCurrencyHint: true,
    convertedPreviewAmount:
      secondaryRate > 0 ? (numericAmountValue * primaryRate) / secondaryRate : 0,
  };
}

function resolveQuickCreateFallbackType(
  operationType: QuickOperationType,
  suggestedType?: AccountType,
): AccountType {
  if (suggestedType) return suggestedType;
  if (operationType === QuickOperationType.EXPENSE) return AccountType.EXPENSE;
  if (operationType === QuickOperationType.INCOME) return AccountType.INCOME;
  return AccountType.ASSET;
}

function getSecondaryFilterMode(operationType: QuickOperationType) {
  if (operationType === QuickOperationType.EXPENSE) return 'EXPENSES' as const;
  if (operationType === QuickOperationType.INCOME) return 'INCOMES' as const;
  return 'PAYMENT_ACCOUNTS' as const;
}

function applyInitialValues(
  initialValues: QuickTransactionFormProps['initialValues'],
  setters: {
    setOperationType: (v: QuickOperationType) => void;
    setAccountingDate: (v: string) => void;
    setPrimaryAccountId: (v: string) => void;
    setSecondaryAccountId: (v: string) => void;
    setAmount: (v: number | string) => void;
    setDescription: (v: string) => void;
  },
) {
  if (!initialValues) return;
  if (initialValues.operationType !== undefined) {
    setters.setOperationType(initialValues.operationType);
  }
  if (initialValues.accountingDate !== undefined) {
    setters.setAccountingDate(initialValues.accountingDate);
  }
  if (initialValues.primaryAccountId !== undefined) {
    setters.setPrimaryAccountId(initialValues.primaryAccountId);
  }
  if (initialValues.secondaryAccountId !== undefined) {
    setters.setSecondaryAccountId(initialValues.secondaryAccountId);
  }
  if (initialValues.amount !== undefined) {
    setters.setAmount(initialValues.amount);
  }
  if (initialValues.description !== undefined) {
    setters.setDescription(initialValues.description);
  }
}

export function QuickTransactionForm({
  accounts,
  baseCurrency = { code: 'PYG', symbol: '₲', decimalPlaces: 0 },
  initialValues,
  isEditMode = false,
  creditCards = [],
  onSubmit,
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

  // Validation error states
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sync initial values if they change
  useEffect(() => {
    applyInitialValues(initialValues, {
      setOperationType,
      setAccountingDate,
      setPrimaryAccountId,
      setSecondaryAccountId,
      setAmount,
      setDescription,
    });
  }, [initialValues]);

  // Dynamic field labels and placeholders based on operation type
  const getPrimaryConfig = () => getPrimaryFieldConfig(operationType);
  const getSecondaryConfig = () => getSecondaryFieldConfig(operationType);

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
    if (selectedSecondary && isSecondaryIncompatibleWithOperation(newType, selectedSecondary)) {
      setSecondaryAccountId('');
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

  const activeCreditCards = useMemo(
    () => creditCards.filter((c) => c.status !== 'INACTIVE'),
    [creditCards],
  );

  const handoff = useMemo(
    () =>
      resolveHandoffTarget({
        isEditMode,
        operationType,
        primaryAccount,
        selectedCreditCard,
        activeCreditCards,
      }),
    [isEditMode, operationType, primaryAccount, selectedCreditCard, activeCreditCards],
  );
  const showInstallmentHandoff = handoff.show;
  const isManagedCardExpense = handoff.isManaged;
  const installmentHandoffHref = buildInstallmentRedirectHref({
    cardId: handoff.cardId,
    amount,
    description,
    accountingDate,
    secondaryAccountId,
  });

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

  const { decimalPlaces: activeDecimalPlaces } = resolveCurrencyInfo(activeCurrency);
  const numericAmountValue = Number(amount) || 0;

  const validateForm = useCallback((): boolean => {
    const newErrors: Record<string, string> = {};

    if (!accountingDate.trim()) {
      newErrors.accountingDate = 'La fecha es obligatoria';
    }
    if (!primaryAccountId) {
      newErrors.primaryAccountId = getPrimaryFieldConfig(operationType).error;
    }
    if (!secondaryAccountId) {
      newErrors.secondaryAccountId = getSecondaryFieldConfig(operationType).error;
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

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  }, [accountingDate, primaryAccountId, secondaryAccountId, operationType, amount, description]);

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
      const counterpartAmount = computeCounterpartAmount(
        numericAmount,
        primaryAccount,
        secondaryAccount,
      );

      let entries: CreateTransactionRequest['entries'];

      if (operationType === QuickOperationType.INCOME) {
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
        // Expense (DEBIT expense category) or Transfer (DEBIT destination account), CREDIT primary/source account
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
      description,
      accountingDate,
      secondaryAccountId,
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

  const isZeroDecimal = activeDecimalPlaces === 0;
  const primaryConfig = getPrimaryConfig();
  const secondaryConfig = getSecondaryConfig();
  const { showCrossCurrencyHint, convertedPreviewAmount } = computeCrossCurrencyPreview(
    numericAmountValue,
    primaryAccount,
    secondaryAccount,
  );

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
          {OPERATION_TYPE_OPTIONS.map((opt) => {
            const isSelected = operationType === opt.type;
            const OpIcon = opt.Icon;
            return (
              <button
                key={opt.type}
                type="button"
                aria-label={opt.ariaLabel}
                aria-pressed={isSelected}
                disabled={loading}
                onClick={() => handleOperationTypeChange(opt.type)}
                className={cn(
                  'group relative flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-2 sm:gap-2.5 py-2.5 px-3 rounded-xl border text-xs transition-all duration-200 select-none min-h-11 text-left cursor-pointer active:scale-[0.98]',
                  isSelected
                    ? opt.activeBtn
                    : 'bg-white dark:bg-slate-800/90 text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-slate-700/70 hover:bg-slate-50 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-600 font-medium',
                  loading && 'opacity-60 cursor-not-allowed pointer-events-none',
                )}
              >
                <span
                  className={cn(
                    'w-7 h-7 rounded-lg flex items-center justify-center transition-colors shrink-0',
                    isSelected ? opt.activeIcon : opt.inactiveIcon,
                  )}
                >
                  <OpIcon className="w-4 h-4" />
                </span>
                <div className="flex flex-col min-w-0">
                  <span className="text-xs sm:text-sm font-medium truncate">{opt.label}</span>
                </div>
              </button>
            );
          })}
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
            <p className="text-2xs font-medium text-rose-600 dark:text-rose-400">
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
            filterMode={getSecondaryFilterMode(operationType)}
            label={secondaryConfig.label}
            placeholder={secondaryConfig.placeholder}
            baseCurrency={baseCurrency}
            onQuickCreateAccount={
              onQuickCreateAccount
                ? (name, suggestedType) =>
                    onQuickCreateAccount(
                      name,
                      'secondary',
                      resolveQuickCreateFallbackType(operationType, suggestedType),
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
            <p className="text-2xs font-medium text-rose-600 dark:text-rose-400">{errors.amount}</p>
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
            <p className="text-2xs font-medium text-rose-600 dark:text-rose-400">
              {errors.description}
            </p>
          )}
        </div>

        {/* Credit Card Installments Handoff Banner */}
        {showInstallmentHandoff && (
          <div
            data-testid="credit-card-installments-handoff"
            className="rounded-xl border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50/70 dark:bg-indigo-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-indigo-100 dark:bg-indigo-900/50 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
                <CreditCard className="w-4 h-4" />
              </div>
              <div className="space-y-0.5 min-w-0">
                <p className="text-xs font-semibold text-foreground">
                  {isManagedCardExpense
                    ? '¿Es una compra en cuotas?'
                    : '¿Compra en cuotas con tarjeta?'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {isManagedCardExpense
                    ? 'Registrá las cuotas, tasa y cargos en la calculadora de la tarjeta.'
                    : 'Cargala desde la sección de tarjetas para proyectar cada cuota en su extracto.'}
                </p>
              </div>
            </div>
            <Link
              href={installmentHandoffHref}
              className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span>Cargar compra en cuotas</span>
            </Link>
          </div>
        )}
      </div>

      {/* 3. Consolidated Action Bar */}
      <div className="pt-3 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
        <div className="hidden sm:flex items-center gap-2 text-2xs text-slate-400 dark:text-slate-500 font-medium">
          <kbd className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-3xs">
            Ctrl
          </kbd>
          <span>+</span>
          <kbd className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-3xs">
            Enter
          </kbd>
          <span>para guardar rápidamente</span>
        </div>

        <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
          <button
            type="button"
            disabled={loading || isSubmitting}
            onClick={onCancel}
            className="flex-1 sm:flex-initial px-4 py-2.5 min-h-11 text-xs font-bold rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={loading || isSubmitting}
            className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-6 py-2.5 min-h-11 text-xs font-bold rounded-xl text-white bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] transition-all shadow-md shadow-indigo-500/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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
