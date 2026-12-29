'use client';

import React, { useState, useEffect, useId } from 'react';
import { X, AlertCircle, ChevronDown, Check } from 'lucide-react';
import { api } from '../services/api';
import { getErrorMessage, resolveCurrencyInfo } from '../lib/utils';
import { AccountType } from '@sistema-contable/shared';
import { MoneyInput } from './ui/MoneyInput';

interface Currency {
  id: string;
  code: string;
  name: string;
  symbol: string;
  decimalPlaces?: number;
  isBase: boolean;
}

interface ParentAccount {
  id: string;
  name: string;
  type: string;
  parentId?: string | null;
  systemRole?: string | null;
  isControlAccount?: boolean;
  controlType?: string | null;
}

interface Account {
  id: string;
  name: string;
  type: AccountType;
  currencyId: string;
  parentId?: string | null;
  systemRole?: string | null;
}

type AccountModalScope = 'ALL' | 'ACCOUNTS' | 'CATEGORIES';

interface AccountModalProps {
  onClose: () => void;
  onSuccess: (createdAccount?: Account) => void;
  parentCandidates: ParentAccount[];
  scope?: AccountModalScope;
  initialName?: string;
  initialType?: AccountType;
  initialParentId?: string;
  initialIsCashOrBank?: boolean;
  accountToEdit?: {
    id: string;
    name: string;
    type: AccountType;
    isCashOrBank?: boolean;
    hasTransactions?: boolean;
  };
}

function resolveAccountModalCopy(
  scope: AccountModalScope,
  isEditing: boolean,
): {
  modalTitle: string;
  nameLabel: string;
  namePlaceholder: string;
  parentLabel: string;
  parentEmptyOption: string;
  submitLabel: string;
} {
  if (scope === 'CATEGORIES') {
    return {
      modalTitle: isEditing ? 'Editar categoría' : 'Nueva categoría',
      nameLabel: 'Nombre de la categoría',
      namePlaceholder: 'Ej. Comida, Sueldo, Transporte',
      parentLabel: 'Categoría padre (opcional)',
      parentEmptyOption: 'Ninguna (es categoría principal)',
      submitLabel: isEditing ? 'Guardar cambios' : 'Crear categoría',
    };
  }
  if (scope === 'ACCOUNTS') {
    return {
      modalTitle: isEditing ? 'Editar cuenta' : 'Nueva cuenta',
      nameLabel: 'Nombre de la cuenta',
      namePlaceholder: 'Ej. Efectivo, Banco Itaú, Billetera',
      parentLabel: 'Cuenta padre (opcional)',
      parentEmptyOption: 'Ninguna (es cuenta principal)',
      submitLabel: isEditing ? 'Guardar cambios' : 'Crear cuenta',
    };
  }
  return {
    modalTitle: isEditing ? 'Editar Cuenta o Categoría' : 'Crear Cuenta o Categoría',
    nameLabel: 'Nombre de la cuenta',
    namePlaceholder: 'Ej. Efectivo, Comida, Sueldo',
    parentLabel: 'Cuenta / Categoría Padre (Opcional)',
    parentEmptyOption: 'Ninguna (es cuenta principal)',
    submitLabel: isEditing ? 'Guardar cambios' : 'Crear cuenta',
  };
}

const ALL_ACCOUNT_TYPE_OPTIONS = [
  {
    value: AccountType.ASSET,
    label: 'Activo',
    description: 'Efectivo, cuentas bancarias, inversiones y bienes',
  },
  {
    value: AccountType.LIABILITY,
    label: 'Pasivo',
    description: 'Deudas, préstamos y tarjetas de crédito',
  },
  {
    value: AccountType.INCOME,
    label: 'Ingreso',
    description: 'Sueldos, ventas, honorarios y entradas de dinero',
  },
  {
    value: AccountType.EXPENSE,
    label: 'Gasto',
    description: 'Gastos, compras, servicios, comida y transporte',
  },
];

function getAccountTypeOptionsForScope(scope: AccountModalScope) {
  if (scope === 'ACCOUNTS') {
    return ALL_ACCOUNT_TYPE_OPTIONS.filter(
      (opt) => opt.value === AccountType.ASSET || opt.value === AccountType.LIABILITY,
    );
  }
  if (scope === 'CATEGORIES') {
    return ALL_ACCOUNT_TYPE_OPTIONS.filter(
      (opt) => opt.value === AccountType.INCOME || opt.value === AccountType.EXPENSE,
    );
  }
  return ALL_ACCOUNT_TYPE_OPTIONS;
}

export default function AccountModal({
  onClose,
  onSuccess,
  parentCandidates,
  scope = 'ALL',
  initialName,
  initialType,
  initialParentId,
  initialIsCashOrBank,
  accountToEdit,
}: AccountModalProps) {
  const titleId = useId();
  const isEditing = !!accountToEdit;
  const isCategoriesScope = scope === 'CATEGORIES';
  const defaultType = isCategoriesScope ? AccountType.EXPENSE : AccountType.ASSET;

  const [name, setName] = useState(accountToEdit?.name || initialName || '');
  const [type, setType] = useState<AccountType>(accountToEdit?.type || initialType || defaultType);
  const [isCashOrBank, setIsCashOrBank] = useState<boolean>(
    accountToEdit?.isCashOrBank ?? initialIsCashOrBank ?? false,
  );
  const [initialBalance, setInitialBalance] = useState<string>('');
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [selectedCurrencyId, setSelectedCurrencyId] = useState('');
  const [selectedParentId, setSelectedParentId] = useState(initialParentId || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const isLocked = isEditing && accountToEdit?.hasTransactions;

  useEffect(() => {
    fetchCurrencies();
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const handleNameChange = (val: string) => {
    setName(val);
    if (type === AccountType.ASSET && !isEditing && !initialIsCashOrBank) {
      const lower = val.toLowerCase();
      const isKeywordMatch =
        lower.includes('efectivo') ||
        lower.includes('caja') ||
        lower.includes('banco') ||
        /\bmp\b/.test(lower);
      setIsCashOrBank(isKeywordMatch);
    }
  };

  const handleTypeChange = (newType: AccountType) => {
    setType(newType);
    setSelectedParentId('');
    if (newType !== AccountType.ASSET) {
      setIsCashOrBank(false);
    }
  };

  const fetchCurrencies = async () => {
    try {
      const data = await api.currencies.list();
      setCurrencies(data || []);
      const base = data?.find((c: Currency) => c.isBase);
      if (base) {
        setSelectedCurrencyId(base.id);
      }
    } catch {
      setError('Error al cargar monedas.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    setLoading(true);
    setError('');

    try {
      if (isEditing) {
        await api.accounts.update(accountToEdit.id, {
          name: name.trim(),
          isCashOrBank,
        });
        onSuccess();
      } else {
        const created = await api.accounts.create({
          name: name.trim(),
          type,
          currencyId: selectedCurrencyId,
          parentId: selectedParentId || null,
          isCashOrBank,
          initialBalance: initialBalance !== '' ? Number(initialBalance) : undefined,
        });
        onSuccess(created);
      }
      onClose();
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Error al guardar la cuenta.'));
    } finally {
      setLoading(false);
    }
  };

  const [isTypeMenuOpen, setIsTypeMenuOpen] = useState(false);
  const typeMenuRef = React.useRef<HTMLDivElement>(null);

  const accountTypeOptions = getAccountTypeOptionsForScope(scope);

  const currentTypeOption =
    accountTypeOptions.find((opt) => opt.value === type) || accountTypeOptions[0];

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (typeMenuRef.current && !typeMenuRef.current.contains(e.target as Node)) {
        setIsTypeMenuOpen(false);
      }
    };
    if (isTypeMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isTypeMenuOpen]);

  // Filter possible parent accounts (same type, no parent itself, and not system/control/capital/equity)
  const filteredParents = parentCandidates.filter(
    (a) =>
      a.type === type &&
      !a.parentId &&
      !a.systemRole &&
      !a.isControlAccount &&
      a.type !== AccountType.EQUITY &&
      a.name.trim().toLowerCase() !== 'capital',
  );

  const selectedCurrency = currencies.find((c) => c.id === selectedCurrencyId);
  const selectedCurrencyInfo = resolveCurrencyInfo(selectedCurrency);

  const { modalTitle, nameLabel, namePlaceholder, parentLabel, parentEmptyOption, submitLabel } =
    resolveAccountModalCopy(scope, isEditing);

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white dark:bg-slate-800 rounded-2xl sm:rounded-3xl w-full max-w-md shadow-2xl border border-slate-100 dark:border-slate-700 animate-in zoom-in-95 duration-200 max-h-full flex flex-col"
      >
        {/* Header */}
        <div className="flex justify-between items-center px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <div>
            <h2
              id={titleId}
              className="text-sm sm:text-base font-bold text-slate-800 dark:text-slate-100"
            >
              {modalTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 transition cursor-pointer"
          >
            <X className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-slate-500" />
          </button>
        </div>

        {/* Content */}
        <form
          onSubmit={handleSave}
          className="p-4 sm:p-6 space-y-3.5 sm:space-y-4 overflow-y-auto flex-1"
        >
          {error && (
            <div className="p-3 text-xs text-red-700 bg-red-50 dark:bg-red-950/30 dark:text-red-400 rounded-xl flex items-start gap-2">
              <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-3xs font-bold uppercase text-slate-400 dark:text-slate-500 mb-1">
              {nameLabel}
            </label>
            <input
              type="text"
              value={name}
              required
              placeholder={namePlaceholder}
              onChange={(e) => handleNameChange(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs outline-none focus:border-indigo-500 text-slate-800 dark:text-slate-200 font-semibold"
            />
          </div>

          <div ref={typeMenuRef} className="relative">
            <label className="block text-3xs font-bold uppercase text-slate-400 dark:text-slate-500 mb-1">
              Tipo
            </label>
            {isEditing ? (
              <div className="w-full bg-slate-100 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center justify-between opacity-80 cursor-not-allowed">
                <span>{currentTypeOption.label}</span>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  aria-label="Tipo"
                  aria-expanded={isTypeMenuOpen}
                  onClick={() => setIsTypeMenuOpen(!isTypeMenuOpen)}
                  className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs outline-none focus:border-indigo-500 font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between text-left transition hover:bg-slate-100/70 dark:hover:bg-slate-800"
                >
                  <span>{currentTypeOption.label}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                      isTypeMenuOpen ? 'rotate-180 text-indigo-500' : ''
                    }`}
                  />
                </button>

                {isTypeMenuOpen && (
                  <div className="absolute top-full left-0 right-0 mt-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-20 py-1.5 overflow-hidden animate-in fade-in zoom-in-95 duration-100 divide-y divide-slate-100 dark:divide-slate-700/50">
                    {accountTypeOptions.map((opt) => {
                      const isSelected = opt.value === type;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => {
                            handleTypeChange(opt.value);
                            setIsTypeMenuOpen(false);
                          }}
                          className={`w-full text-left px-3.5 py-2.5 flex items-start justify-between gap-2 transition ${
                            isSelected
                              ? 'bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-700/50 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <div>
                            <span className="block text-xs font-bold">{opt.label}</span>
                            <span className="block text-4xs text-slate-400 dark:text-slate-500 mt-0.5 leading-tight">
                              {opt.description}
                            </span>
                          </div>
                          {isSelected && (
                            <Check className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Saldo Field only on Account Creation for ASSET or LIABILITY */}
          {!isCategoriesScope && !isEditing && (type === 'ASSET' || type === 'LIABILITY') && (
            <div>
              <label className="block text-3xs font-bold uppercase text-slate-400 dark:text-slate-500 mb-1">
                Saldo (Opcional)
              </label>
              <MoneyInput
                value={initialBalance}
                decimalPlaces={selectedCurrencyInfo.decimalPlaces}
                allowNegative
                onFocus={(e) => e.target.select()}
                onValueChange={(raw) => setInitialBalance(raw)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs outline-none focus:border-indigo-500 text-slate-800 dark:text-slate-200 font-semibold"
              />
              <p className="text-4xs text-slate-400 dark:text-slate-500 mt-1 font-medium">
                Saldo inicial con el que empieza esta cuenta.
              </p>
            </div>
          )}

          {!isCategoriesScope && type === 'ASSET' && (
            <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl">
              <div>
                <label
                  htmlFor="isCashOrBankToggle"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  Es cuenta de Efectivo/Banco
                </label>
                <p className="text-5xs text-slate-400 dark:text-slate-500">
                  {isLocked
                    ? 'Inmutable: La cuenta posee transacciones registradas'
                    : 'Incluye los movimientos de esta cuenta en el reporte de Flujo de Caja'}
                </p>
              </div>
              <input
                id="isCashOrBankToggle"
                type="checkbox"
                checked={isCashOrBank}
                disabled={!!isLocked}
                onChange={(e) => setIsCashOrBank(e.target.checked)}
                className="w-4 h-4 text-indigo-600 rounded border-slate-300 focus:ring-indigo-500 disabled:opacity-50 cursor-pointer"
              />
            </div>
          )}

          {!isEditing && (
            <div>
              <label className="block text-3xs font-bold uppercase text-slate-400 dark:text-slate-500 mb-1">
                Moneda
              </label>
              <select
                value={selectedCurrencyId}
                required
                onChange={(e) => setSelectedCurrencyId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs outline-none focus:border-indigo-500 font-semibold text-slate-700 dark:text-slate-200"
              >
                {currencies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} - {c.name} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
          )}

          {!isEditing && filteredParents.length > 0 && (
            <div>
              <label className="block text-3xs font-bold uppercase text-slate-400 dark:text-slate-500 mb-1">
                {parentLabel}
              </label>
              <select
                value={selectedParentId}
                onChange={(e) => setSelectedParentId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5 text-xs outline-none focus:border-indigo-500 font-semibold text-slate-700 dark:text-slate-200"
              >
                <option value="">{parentEmptyOption}</option>
                {filteredParents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex space-x-2 pt-4 border-t border-slate-100 dark:border-slate-700">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs hover:bg-slate-300 transition cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading || !name.trim()}
              className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-xs shadow-md transition disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Guardando...' : submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
