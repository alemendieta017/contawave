'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Search, ChevronDown, Plus, X, Check, Lock } from 'lucide-react';
import { formatCurrency, cn, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import { AccountType, getAccountCapabilities } from '@sistema-contable/shared';

type AccountPickerFilterMode =
  'ALL' | 'PAYMENT_ACCOUNTS' | 'CASH_BANK' | 'EXPENSES' | 'INCOMES' | 'ASSETS';

export interface AccountPickerSheetProps {
  accounts: AccountOption[];
  selectedAccountId?: string;
  onSelect: (account: AccountOption) => void;
  allowedTypes?: AccountType[];
  filterMode?: AccountPickerFilterMode;
  label?: string;
  placeholder?: string;
  baseCurrency?: CurrencyInfo;
  onQuickCreateAccount?: (initialName: string, suggestedType?: AccountType) => void;
  prioritizeFinancialExpenses?: boolean;
  allowEmpty?: boolean;
  emptyLabel?: string;
  onClear?: () => void;
  renderTrigger?: (props: {
    open: () => void;
    selectedAccount?: AccountOption;
    isOpen: boolean;
  }) => React.ReactNode;
  error?: string;
  disabled?: boolean;
  className?: string;
}

const FINANCIAL_EXPENSE_KEYWORDS = [
  'interés',
  'interes',
  'financ',
  'seguro',
  'iva',
  'impuesto',
  'comisi',
  'banco',
  'bancari',
  'mora',
  'cargo',
  'administrativ',
  'préstamo',
  'prestamo',
  'solidaridad',
  'tarjeta',
];

function isFinancialExpenseAccount(name: string): boolean {
  const lower = (name || '').toLowerCase();
  return FINANCIAL_EXPENSE_KEYWORDS.some((kw) => lower.includes(kw));
}

type TabConfig = {
  id: string;
  type?: AccountType;
  label: string;
  dot: string | null;
};

const ALL_TABS: TabConfig[] = [
  { id: 'ALL', label: 'Todos', dot: null },
  { id: AccountType.ASSET, type: AccountType.ASSET, label: 'Activos', dot: 'bg-emerald-500' },
  { id: AccountType.LIABILITY, type: AccountType.LIABILITY, label: 'Pasivos', dot: 'bg-rose-500' },
  { id: AccountType.EXPENSE, type: AccountType.EXPENSE, label: 'Gastos', dot: 'bg-rose-500' },
  { id: AccountType.INCOME, type: AccountType.INCOME, label: 'Ingresos', dot: 'bg-sky-500' },
  { id: AccountType.EQUITY, type: AccountType.EQUITY, label: 'Patrimonio', dot: 'bg-violet-500' },
];

function getControlAccountMeta(
  account: Pick<AccountOption, 'isControlAccount' | 'controlType' | 'systemRole'>,
): { moduleName: string; tooltip: string } | null {
  const isControl =
    Boolean(account.isControlAccount) ||
    account.systemRole === 'ACCOUNTS_RECEIVABLE' ||
    account.systemRole === 'ACCOUNTS_PAYABLE';
  if (!isControl) return null;

  if (
    account.controlType === 'RECEIVABLE' ||
    account.controlType === 'PAYABLE' ||
    account.systemRole === 'ACCOUNTS_RECEIVABLE' ||
    account.systemRole === 'ACCOUNTS_PAYABLE'
  ) {
    return {
      moduleName: 'Pagos y Cobros',
      tooltip: 'Gestionada desde el módulo Pagos y Cobros',
    };
  }
  if (account.controlType === 'LOAN') {
    return {
      moduleName: 'Préstamos',
      tooltip: 'Gestionada desde el módulo Préstamos',
    };
  }
  if (account.controlType === 'CREDIT_CARD') {
    return {
      moduleName: 'Tarjetas de Crédito',
      tooltip: 'Gestionada desde el módulo Tarjetas de Crédito',
    };
  }
  return {
    moduleName: 'Módulo especializado',
    tooltip: 'Gestionada desde su módulo especializado',
  };
}

const ORDERED_GROUPS: Array<{
  type: AccountType;
  label: string;
}> = [
  { type: AccountType.ASSET, label: 'Activos' },
  { type: AccountType.LIABILITY, label: 'Pasivos' },
  { type: AccountType.EXPENSE, label: 'Gastos' },
  { type: AccountType.INCOME, label: 'Ingresos' },
  { type: AccountType.EQUITY, label: 'Patrimonio Neto' },
];

const FILTER_MODE_ALLOWED_TYPES: Record<string, AccountType[]> = {
  PAYMENT_ACCOUNTS: [AccountType.ASSET, AccountType.LIABILITY],
  CASH_BANK: [AccountType.ASSET],
  EXPENSES: [AccountType.EXPENSE],
  INCOMES: [AccountType.INCOME],
  ASSETS: [AccountType.ASSET],
};

const ALL_ACCOUNT_TYPES: AccountType[] = [
  AccountType.ASSET,
  AccountType.LIABILITY,
  AccountType.EQUITY,
  AccountType.INCOME,
  AccountType.EXPENSE,
];

function isAccountOperableForMode(
  a: AccountOption,
  selectedAccountId: string | undefined,
  filterMode: string,
  effectiveAllowedTypes: AccountType[],
): boolean {
  if (a.systemRole === 'NET_INCOME') return false;
  if (a.status === 'INACTIVE' && a.id !== selectedAccountId) return false;
  if (filterMode === 'PAYMENT_ACCOUNTS') {
    return a.isCashOrBank || a.type === AccountType.ASSET || a.type === AccountType.LIABILITY;
  }
  if (filterMode === 'CASH_BANK') {
    return Boolean(a.isCashOrBank) && a.type === AccountType.ASSET;
  }
  return effectiveAllowedTypes.includes(a.type);
}

function resolveSuggestedAccountType(
  activeTab: string,
  filterMode: string,
  allowedTypes?: AccountType[],
): AccountType | undefined {
  if (activeTab !== 'ALL' && Object.values(AccountType).includes(activeTab as AccountType)) {
    return activeTab as AccountType;
  }
  const byMode: Record<string, AccountType> = {
    EXPENSES: AccountType.EXPENSE,
    INCOMES: AccountType.INCOME,
    PAYMENT_ACCOUNTS: AccountType.ASSET,
    ASSETS: AccountType.ASSET,
    CASH_BANK: AccountType.ASSET,
  };
  if (byMode[filterMode]) return byMode[filterMode];
  if (allowedTypes && allowedTypes.length === 1) return allowedTypes[0];
  return undefined;
}

const ACCOUNT_TYPE_BADGE_CLASSES: Record<string, string> = {
  [AccountType.ASSET]:
    'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400',
  [AccountType.LIABILITY]: 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400',
  [AccountType.EXPENSE]: 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400',
  [AccountType.INCOME]: 'bg-sky-50 text-sky-700 dark:bg-sky-950/30 dark:text-sky-400',
  [AccountType.EQUITY]: 'bg-violet-50 text-violet-700 dark:bg-violet-950/30 dark:text-violet-400',
};

const ACCOUNT_TYPE_LABELS_ES: Record<string, string> = {
  [AccountType.ASSET]: 'Activo',
  [AccountType.LIABILITY]: 'Pasivo',
  [AccountType.EXPENSE]: 'Gasto',
  [AccountType.INCOME]: 'Ingreso',
  [AccountType.EQUITY]: 'Patrimonio',
};

const getTypeBadgeClasses = (type: string) =>
  ACCOUNT_TYPE_BADGE_CLASSES[type] ??
  'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';

const getTypeLabel = (type: string) => ACCOUNT_TYPE_LABELS_ES[type] ?? type;

function highlightMatch(text: string, query: string) {
  const trimmed = query.trim();
  if (!trimmed) return <span>{text}</span>;
  const parts = text.split(
    new RegExp(`(${trimmed.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')})`, 'gi'),
  );
  return (
    <span>
      {parts.map((part, i) =>
        part.toLowerCase() === trimmed.toLowerCase() ? (
          <mark
            key={i}
            className="bg-indigo-100 text-indigo-950 dark:bg-indigo-950/60 dark:text-indigo-200 px-0.5 rounded-xs font-bold"
          >
            {part}
          </mark>
        ) : (
          <span key={i}>{part}</span>
        ),
      )}
    </span>
  );
}

function isTouchOrMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.innerWidth < 640 ||
    Boolean(window.matchMedia?.('(pointer: coarse)').matches) ||
    ('ontouchstart' in window && window.innerWidth < 1024)
  );
}

function handlePickerKeyNavigation<T extends { kind: string }>(
  e: React.KeyboardEvent<HTMLInputElement>,
  flatItems: T[],
  focusedIndex: number,
  setFocusedIndex: React.Dispatch<React.SetStateAction<number>>,
  onActivateItem: (item: T) => void,
  onClose: () => void,
) {
  if (flatItems.length === 0) return;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    setFocusedIndex((prev) => (prev + 1 < flatItems.length ? prev + 1 : 0));
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    setFocusedIndex((prev) => (prev - 1 >= 0 ? prev - 1 : flatItems.length - 1));
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const targetIdx = focusedIndex >= 0 ? focusedIndex : 0;
    if (targetIdx < flatItems.length) {
      onActivateItem(flatItems[targetIdx]);
    }
  } else if (e.key === 'Escape') {
    e.preventDefault();
    onClose();
  }
}

function getAccountOptionClassName(
  isLocked: boolean,
  isSelected: boolean,
  isFocused: boolean,
): string {
  if (isLocked) {
    return 'opacity-65 cursor-not-allowed bg-slate-50/60 dark:bg-slate-900/40 text-slate-500 dark:text-slate-400';
  }
  if (isSelected) {
    return 'bg-indigo-50/80 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200 font-semibold';
  }
  if (isFocused) {
    return 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100';
  }
  return 'text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800';
}

interface AccountPickerDefaultTriggerProps {
  isOpen: boolean;
  disabled: boolean;
  error?: string;
  selectedAccount?: AccountOption;
  selectedAccountId?: string;
  allowEmpty: boolean;
  emptyLabel: string;
  placeholder: string;
  formatAccountName: (a: AccountOption) => string;
  isBalanceEligible: (type?: string) => boolean;
  formatAccBalance: (a: AccountOption) => string;
  onOpen: () => void;
}

function AccountPickerDefaultTrigger({
  isOpen,
  disabled,
  error,
  selectedAccount,
  selectedAccountId,
  allowEmpty,
  emptyLabel,
  placeholder,
  formatAccountName,
  isBalanceEligible,
  formatAccBalance,
  onOpen,
}: AccountPickerDefaultTriggerProps) {
  let labelContent: React.ReactNode;
  if (selectedAccount) {
    labelContent = formatAccountName(selectedAccount);
  } else {
    const emptyText = allowEmpty && !selectedAccountId ? emptyLabel : placeholder;
    labelContent = (
      <span className="text-slate-400 dark:text-slate-500 font-normal">{emptyText}</span>
    );
  }
  const showBalance =
    selectedAccount &&
    isBalanceEligible(selectedAccount.type) &&
    selectedAccount.balance !== undefined;
  return (
    <button
      type="button"
      role="combobox"
      aria-expanded={isOpen}
      aria-haspopup="dialog"
      disabled={disabled}
      onClick={() => !disabled && onOpen()}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
          e.preventDefault();
          onOpen();
        }
      }}
      className={cn(
        'w-full flex items-center justify-between gap-2 px-3.5 py-2.5 min-h-11 text-xs font-medium rounded-xl border bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 transition text-left outline-none focus:ring-4 focus:ring-indigo-500/15 focus:border-indigo-500',
        error
          ? 'border-rose-500 dark:border-rose-600 focus:ring-rose-500/15'
          : 'border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-slate-600 shadow-2xs',
        disabled && 'opacity-50 cursor-not-allowed bg-slate-50 dark:bg-slate-900',
      )}
    >
      <div className="flex items-center gap-2 min-w-0 flex-1">
        <span className="truncate font-semibold">{labelContent}</span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {showBalance && (
          <span
            className={cn(
              'text-xs font-bold px-2 py-0.5 rounded-lg tabular-nums',
              (selectedAccount.balance ?? 0) < 0
                ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
            )}
          >
            {formatAccBalance(selectedAccount)}
          </span>
        )}
        <ChevronDown
          className={cn(
            'w-4 h-4 text-slate-400 transition-transform duration-200',
            isOpen && 'rotate-180',
          )}
        />
      </div>
    </button>
  );
}

export default function AccountPickerSheet({
  accounts,
  selectedAccountId,
  onSelect,
  allowedTypes,
  filterMode = 'ALL',
  label,
  placeholder = 'Seleccionar cuenta...',
  baseCurrency,
  onQuickCreateAccount,
  prioritizeFinancialExpenses = false,
  allowEmpty = false,
  emptyLabel = 'Elegir al momento de pagar',
  onClear,
  renderTrigger,
  error,
  disabled = false,
  className,
}: AccountPickerSheetProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('ALL');
  const [expenseScope, setExpenseScope] = useState<'FINANCIAL' | 'ALL'>('FINANCIAL');
  const [focusedIndex, setFocusedIndex] = useState(-1);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);

  // Helper to format parent hierarchy
  const formatAccountName = useCallback(
    (a: AccountOption) => {
      if (a.parentId) {
        const parent = accounts.find((p) => p.id === a.parentId);
        if (parent) {
          return `${parent.name} › ${a.name}`;
        }
      }
      return a.name;
    },
    [accounts],
  );

  const getParentName = useCallback(
    (parentId: string) => {
      const parent = accounts.find((p) => p.id === parentId);
      return parent ? parent.name : '';
    },
    [accounts],
  );

  // Currency balance helper
  const isBalanceEligible = (type?: string) =>
    type === AccountType.ASSET || type === AccountType.LIABILITY;

  const formatAccBalance = useCallback(
    (a: AccountOption) => {
      const curInfo = a.currencySymbol
        ? {
            code: a.currencyCode,
            symbol: a.currencySymbol,
            decimalPlaces: a.decimalPlaces,
          }
        : baseCurrency;
      return formatCurrency(a.balance, curInfo);
    },
    [baseCurrency],
  );

  // Currently selected account
  const selectedAccount = useMemo(() => {
    return accounts.find((a) => a.id === selectedAccountId);
  }, [accounts, selectedAccountId]);

  // Determine effective allowed types
  const effectiveAllowedTypes = useMemo<AccountType[]>(() => {
    if (allowedTypes && allowedTypes.length > 0) {
      return allowedTypes;
    }
    return FILTER_MODE_ALLOWED_TYPES[filterMode] ?? ALL_ACCOUNT_TYPES;
  }, [allowedTypes, filterMode]);

  // Operable accounts pool
  const operableAccounts = useMemo(() => {
    return accounts.filter((a) =>
      isAccountOperableForMode(a, selectedAccountId, filterMode, effectiveAllowedTypes),
    );
  }, [accounts, selectedAccountId, effectiveAllowedTypes, filterMode]);

  // Tabs available based on operable accounts
  const availableTabs = useMemo(() => {
    const presentTypes = new Set(operableAccounts.map((a) => a.type));
    return ALL_TABS.filter((tab) => {
      if (tab.id === 'ALL') return true;
      return tab.type && presentTypes.has(tab.type);
    });
  }, [operableAccounts]);

  const hasFinancialExpenses = useMemo(() => {
    if (!prioritizeFinancialExpenses || filterMode !== 'EXPENSES') return false;
    return operableAccounts.some((a) => isFinancialExpenseAccount(a.name));
  }, [prioritizeFinancialExpenses, filterMode, operableAccounts]);

  // Filtered accounts based on search query & active tab
  const filteredAccounts = useMemo(() => {
    const trimmedSearch = search.trim().toLowerCase();
    const limitToFinancial =
      hasFinancialExpenses && expenseScope === 'FINANCIAL' && trimmedSearch.length === 0;

    return operableAccounts.filter((a) => {
      const matchesTab = activeTab === 'ALL' || a.type === activeTab;
      if (!matchesTab) return false;

      if (limitToFinancial && !isFinancialExpenseAccount(a.name) && a.id !== selectedAccountId) {
        return false;
      }

      if (!trimmedSearch) return true;
      const fullName = formatAccountName(a).toLowerCase();
      return fullName.includes(trimmedSearch);
    });
  }, [
    operableAccounts,
    activeTab,
    search,
    formatAccountName,
    hasFinancialExpenses,
    expenseScope,
    selectedAccountId,
  ]);

  // Group filtered accounts by standard accounting order
  const displayGroups = useMemo(() => {
    return ORDERED_GROUPS.map((grp) => ({
      type: grp.type,
      label: grp.label,
      accounts: filteredAccounts.filter((a) => a.type === grp.type),
    })).filter((grp) => grp.accounts.length > 0);
  }, [filteredAccounts]);

  // Determine if search-specific quick create button should appear
  const showSearchQuickCreate = useMemo(() => {
    if (!onQuickCreateAccount) return false;
    const trimmed = search.trim();
    if (!trimmed) return false;
    const hasExactMatch = accounts.some((a) => a.name.toLowerCase() === trimmed.toLowerCase());
    return !hasExactMatch;
  }, [onQuickCreateAccount, search, accounts]);

  // Flat list of selectable items for keyboard navigation
  type FlatItem =
    { kind: 'SEARCH_CREATE'; term: string } | { kind: 'ACCOUNT'; account: AccountOption };

  const flatItems = useMemo<FlatItem[]>(() => {
    const items: FlatItem[] = [];
    if (showSearchQuickCreate) {
      items.push({ kind: 'SEARCH_CREATE', term: search.trim() });
    }
    displayGroups.forEach((grp) => {
      grp.accounts.forEach((acc) => {
        const caps = acc.capabilities ?? getAccountCapabilities(acc);
        if (caps.allowManualEntry) {
          items.push({ kind: 'ACCOUNT', account: acc });
        }
      });
    });
    return items;
  }, [showSearchQuickCreate, search, displayGroups]);

  // Reset focus index on search or tab change
  useEffect(() => {
    setFocusedIndex(-1);
  }, [search, activeTab]);

  // Active descendant ID for ARIA combobox / searchbox
  const activeDescendantId = useMemo(() => {
    if (focusedIndex >= 0 && focusedIndex < flatItems.length) {
      const item = flatItems[focusedIndex];
      if (item.kind === 'ACCOUNT') {
        return `account-sheet-opt-${item.account.id}`;
      }
      if (item.kind === 'SEARCH_CREATE') {
        return 'account-sheet-opt-search-create';
      }
    }
    return undefined;
  }, [focusedIndex, flatItems]);

  // Escape key global handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  // Auto focus search input on desktop only (non-touch / viewport >= 640px)
  useEffect(() => {
    if (!isOpen) {
      setSearch('');
      setActiveTab('ALL');
      setExpenseScope('FINANCIAL');
      setFocusedIndex(-1);
      return;
    }
    if (!isTouchOrMobileViewport()) {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Actions
  const handleSelectAccount = (account: AccountOption) => {
    onSelect(account);
    setIsOpen(false);
  };

  const handleQuickCreate = (initialName: string) => {
    setIsOpen(false);
    onQuickCreateAccount?.(
      initialName,
      resolveSuggestedAccountType(activeTab, filterMode, allowedTypes),
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    handlePickerKeyNavigation(
      e,
      flatItems,
      focusedIndex,
      setFocusedIndex,
      (item) => {
        if (item.kind === 'ACCOUNT') {
          handleSelectAccount(item.account);
        } else if (item.kind === 'SEARCH_CREATE') {
          handleQuickCreate(item.term);
        }
      },
      () => setIsOpen(false),
    );
  };

  // Helper to count accounts in tab
  const getTabCount = (tabId: string) => {
    const trimmed = search.trim().toLowerCase();
    const matchingSearch = operableAccounts.filter((a) =>
      trimmed ? formatAccountName(a).toLowerCase().includes(trimmed) : true,
    );
    if (tabId === 'ALL') return matchingSearch.length;
    return matchingSearch.filter((a) => a.type === tabId).length;
  };

  return (
    <div className={cn('flex flex-col gap-1 w-full', className)}>
      {label && (
        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
          {label}
        </label>
      )}

      {/* Trigger Button */}
      {renderTrigger ? (
        renderTrigger({
          open: () => !disabled && setIsOpen(true),
          selectedAccount,
          isOpen,
        })
      ) : (
        <AccountPickerDefaultTrigger
          isOpen={isOpen}
          disabled={disabled}
          error={error}
          selectedAccount={selectedAccount}
          selectedAccountId={selectedAccountId}
          allowEmpty={allowEmpty}
          emptyLabel={emptyLabel}
          placeholder={placeholder}
          formatAccountName={formatAccountName}
          isBalanceEligible={isBalanceEligible}
          formatAccBalance={formatAccBalance}
          onOpen={() => setIsOpen(true)}
        />
      )}

      {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

      {/* Sheet / Dialog Modal Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-label={label || 'Seleccionar Cuenta'}
        >
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs transition-opacity"
            onClick={() => setIsOpen(false)}
            data-testid="account-picker-backdrop"
          />

          {/* Modal Container */}
          <div className="relative w-full max-w-lg max-h-[var(--sheet-max-h)] rounded-2xl z-50 bg-white dark:bg-slate-900 shadow-2xl flex flex-col border border-slate-100 dark:border-slate-800 animate-in zoom-in-95 duration-200 overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div>
                <h3 className="text-base font-bold text-slate-800 dark:text-slate-100">
                  {label || 'Seleccionar Cuenta'}
                </h3>
                <p className="text-xs font-medium text-slate-400 dark:text-slate-500">
                  Catálogo de cuentas contables
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Cerrar"
                className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search Input Bar */}
            <div className="p-3 sm:p-3.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
              <div className="relative flex items-center">
                <Search className="absolute left-3 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  role="searchbox"
                  aria-autocomplete="list"
                  aria-controls="account-picker-listbox"
                  aria-activedescendant={activeDescendantId}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Buscar por nombre..."
                  className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-9 pr-9 py-2.5 text-sm sm:text-xs font-medium text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Category Filter Tabs Bar */}
            {hasFinancialExpenses && (
              <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 shrink-0">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Categorías sugeridas
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="expense-scope-fin"
                    onClick={() => setExpenseScope('FINANCIAL')}
                    className={cn(
                      'px-3 py-1 rounded-full text-xs font-semibold border transition cursor-pointer',
                      expenseScope === 'FINANCIAL'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
                    )}
                  >
                    Financieras
                  </button>
                  <button
                    type="button"
                    data-testid="expense-scope-all"
                    onClick={() => setExpenseScope('ALL')}
                    className={cn(
                      'px-3 py-1 rounded-full text-xs font-semibold border transition cursor-pointer',
                      expenseScope === 'ALL'
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700',
                    )}
                  >
                    Todas las de gasto
                  </button>
                </div>
              </div>
            )}

            {availableTabs.length > 1 && (
              <div
                role="tablist"
                aria-label="Categorías de cuenta"
                className="flex items-center gap-1.5 px-3 py-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900/30 overflow-x-auto whitespace-nowrap scrollbar-none shrink-0 select-none"
              >
                {availableTabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  const count = getTabCount(tab.id);
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`category-tab-${tab.id}`}
                      onClick={() => setActiveTab(tab.id)}
                      className={cn(
                        'flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full min-h-11 transition-all border shrink-0',
                        isActive
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900 dark:border-slate-100 shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 dark:hover:bg-slate-700',
                      )}
                    >
                      {tab.dot && <span className={cn('w-1.5 h-1.5 rounded-full', tab.dot)} />}
                      <span>{tab.label}</span>
                      <span className="text-xs font-normal opacity-75">({count})</span>
                    </button>
                  );
                })}
              </div>
            )}

            {/* List Content */}
            <div
              id="account-picker-listbox"
              role="listbox"
              aria-label="Cuentas disponibles"
              className="overflow-y-auto flex-1 p-2.5 sm:p-3 space-y-1 min-h-0"
              ref={listContainerRef}
            >
              {/* Empty / Clear Selection Option */}
              {allowEmpty && !search.trim() && (
                <div className="pb-1 mb-1 border-b border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      onClear?.();
                      setIsOpen(false);
                    }}
                    className={cn(
                      'w-full text-left px-3.5 py-2.5 min-h-11 rounded-xl text-xs transition flex items-center justify-between gap-3',
                      !selectedAccountId
                        ? 'bg-indigo-50/80 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-200 font-semibold'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800',
                    )}
                  >
                    <span>{emptyLabel}</span>
                    {!selectedAccountId && (
                      <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    )}
                  </button>
                </div>
              )}

              {/* Dynamic Quick Create Option */}
              {showSearchQuickCreate && (
                <div className="p-1 mb-1">
                  <button
                    type="button"
                    role="option"
                    aria-selected={focusedIndex === 0}
                    id="account-sheet-opt-search-create"
                    onClick={() => handleQuickCreate(search.trim())}
                    className={cn(
                      'w-full text-left px-3 py-2.5 min-h-11 rounded-xl text-xs font-bold flex items-center gap-2 transition bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800',
                      focusedIndex === 0 &&
                        'ring-2 ring-indigo-500 bg-indigo-100 dark:bg-indigo-900',
                    )}
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>Crear cuenta &ldquo;{search.trim()}&rdquo;</span>
                  </button>
                </div>
              )}

              {displayGroups.length === 0 ? (
                <div className="py-12 text-center text-slate-400 dark:text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
                  <Search className="w-8 h-8 text-slate-300 dark:text-slate-600 stroke-1" />
                  <span>No se encontraron cuentas disponibles</span>
                </div>
              ) : (
                displayGroups.map((group) => (
                  <div key={group.type} className="mb-2.5 last:mb-0">
                    {activeTab === 'ALL' && availableTabs.length > 2 && (
                      <div className="px-2 py-1 text-xs font-bold text-slate-400 uppercase tracking-wider sticky top-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs z-10">
                        {group.label}
                      </div>
                    )}
                    <div className="space-y-0.5">
                      {group.accounts.map((acc) => {
                        const isSelected = acc.id === selectedAccountId;
                        const caps = acc.capabilities ?? getAccountCapabilities(acc);
                        const controlMeta = getControlAccountMeta(acc);
                        const isCreditCard = acc.controlType === 'CREDIT_CARD';
                        const isLocked = !caps.allowManualEntry;
                        const flatIdx = flatItems.findIndex(
                          (item) => item.kind === 'ACCOUNT' && item.account.id === acc.id,
                        );
                        const isFocused = !isLocked && flatIdx === focusedIndex;

                        return (
                          <button
                            key={acc.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            aria-disabled={isLocked}
                            disabled={isLocked}
                            title={isLocked ? controlMeta?.tooltip : undefined}
                            data-testid={`account-option-${acc.id}`}
                            id={`account-sheet-opt-${acc.id}`}
                            onClick={() => {
                              if (!isLocked) {
                                handleSelectAccount(acc);
                              }
                            }}
                            className={cn(
                              'w-full text-left px-3.5 py-2.5 min-h-11 rounded-xl text-xs transition flex items-center justify-between gap-3 group outline-none',
                              getAccountOptionClassName(isLocked, isSelected, isFocused),
                            )}
                          >
                            <div className="flex flex-col min-w-0 flex-1">
                              {acc.parentId && (
                                <span className="text-xs text-slate-400 dark:text-slate-500 truncate">
                                  {getParentName(acc.parentId)} ›
                                </span>
                              )}
                              <div className="flex items-center gap-1.5">
                                {isLocked && (
                                  <Lock
                                    aria-hidden="true"
                                    className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0"
                                  />
                                )}
                                <span className="text-sm sm:text-xs font-medium truncate">
                                  {highlightMatch(acc.name, search)}
                                </span>
                                {isCreditCard && (
                                  <span className="text-xs font-semibold px-1.5 py-0.5 rounded-full bg-secondary text-secondary-foreground shrink-0">
                                    Tarjeta
                                  </span>
                                )}
                                {isSelected && !isLocked && (
                                  <Check className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                                )}
                              </div>
                              {isLocked && controlMeta && (
                                <span className="text-xs text-slate-400 dark:text-slate-500 truncate mt-0.5">
                                  {controlMeta.tooltip}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isBalanceEligible(acc.type) && acc.balance !== undefined && (
                                <span
                                  className={cn(
                                    'text-xs font-semibold tabular-nums',
                                    acc.balance < 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-slate-500 dark:text-slate-400',
                                  )}
                                >
                                  {formatAccBalance(acc)}
                                </span>
                              )}
                              <span
                                className={cn(
                                  'text-xs font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md',
                                  getTypeBadgeClasses(acc.type),
                                )}
                              >
                                {getTypeLabel(acc.type)}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Static Quick Create Button pinned at bottom */}
            {onQuickCreateAccount && (
              <div className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 shrink-0">
                <button
                  type="button"
                  onClick={() => handleQuickCreate('')}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 min-h-11 rounded-xl text-xs font-bold text-indigo-600 hover:text-indigo-700 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/50 border border-indigo-200 dark:border-indigo-800 transition"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Crear nueva cuenta</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
