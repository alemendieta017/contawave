'use client';

import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Building2,
  Check,
  CreditCard,
  PiggyBank,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  CurrencySummary,
  ONBOARDING_ACCOUNT_PRESETS_BY_CURRENCY,
  OnboardingAccountIconKey,
} from '@sistema-contable/shared';
import { cn, formatCurrency } from '@/lib/utils';
import { parseAmountInput } from './currency-detection';

export interface OnboardingAccountDraft {
  localId: string;
  name: string;
  balanceInput: string;
}

export interface StepMoneyAccountsProps {
  selectedCurrency: CurrencySummary;
  accounts: OnboardingAccountDraft[];
  onChangeAccounts: (accounts: OnboardingAccountDraft[]) => void;
  onBack: () => void;
  onSkipZero: () => void;
  onContinue: () => void;
}

function PresetIcon({ iconKey }: { iconKey: OnboardingAccountIconKey }) {
  switch (iconKey) {
    case 'cash':
      return <Banknote className="w-4 h-4 shrink-0" />;
    case 'bank':
      return <Building2 className="w-4 h-4 shrink-0" />;
    case 'card':
      return <CreditCard className="w-4 h-4 shrink-0" />;
    case 'savings':
      return <PiggyBank className="w-4 h-4 shrink-0" />;
    case 'wallet':
    default:
      return <Wallet className="w-4 h-4 shrink-0" />;
  }
}

function createLocalId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function StepMoneyAccounts({
  selectedCurrency,
  accounts,
  onChangeAccounts,
  onBack,
  onSkipZero,
  onContinue,
}: StepMoneyAccountsProps) {
  const [customName, setCustomName] = useState('');
  const [error, setError] = useState('');

  const presets = ONBOARDING_ACCOUNT_PRESETS_BY_CURRENCY[selectedCurrency.code] || [];
  const inputMode = selectedCurrency.decimalPlaces === 0 ? 'numeric' : 'decimal';

  const isPresetSelected = (presetName: string) =>
    accounts.some((acc) => acc.name.trim().toLowerCase() === presetName.trim().toLowerCase());

  const handleTogglePreset = (presetName: string) => {
    setError('');
    if (isPresetSelected(presetName)) {
      onChangeAccounts(
        accounts.filter((acc) => acc.name.trim().toLowerCase() !== presetName.trim().toLowerCase()),
      );
      return;
    }

    onChangeAccounts([
      ...accounts,
      {
        localId: createLocalId('acc'),
        name: presetName,
        balanceInput: '',
      },
    ]);
  };

  const handleAddCustomAccount = () => {
    const trimmed = customName.trim();
    if (!trimmed) {
      setError('Ingresá un nombre para la cuenta.');
      return;
    }
    if (isPresetSelected(trimmed)) {
      setError(`Ya agregaste una cuenta llamada "${trimmed}".`);
      return;
    }

    setError('');
    onChangeAccounts([
      ...accounts,
      {
        localId: createLocalId('acc'),
        name: trimmed,
        balanceInput: '',
      },
    ]);
    setCustomName('');
  };

  const handleUpdateBalance = (localId: string, balanceInput: string) => {
    setError('');
    onChangeAccounts(
      accounts.map((acc) => (acc.localId === localId ? { ...acc, balanceInput } : acc)),
    );
  };

  const handleRemoveAccount = (localId: string) => {
    setError('');
    onChangeAccounts(accounts.filter((acc) => acc.localId !== localId));
  };

  const totalAssets = accounts.reduce((sum, acc) => {
    const parsed = parseAmountInput(acc.balanceInput);
    if (Number.isNaN(parsed) || parsed < 0) return sum;
    return sum + parsed;
  }, 0);

  const handleContinueClick = () => {
    for (const acc of accounts) {
      const parsed = parseAmountInput(acc.balanceInput);
      if (Number.isNaN(parsed) || parsed < 0) {
        setError(`El saldo inicial de "${acc.name}" debe ser un número mayor o igual a 0.`);
        return;
      }
    }
    setError('');
    onContinue();
  };

  return (
    <section
      aria-labelledby="onboarding-step-2-title"
      className="bg-card text-card-foreground rounded-xl border border-border p-4 sm:p-6 shadow-xs space-y-6"
    >
      <div className="space-y-1.5">
        <h1
          id="onboarding-step-2-title"
          className="text-xl sm:text-2xl font-bold tracking-tight text-foreground"
        >
          ¿Dónde tenés tu dinero hoy?
        </h1>
        <p className="text-sm text-muted-foreground">
          Elegí tus cuentas o billeteras en {selectedCurrency.code} y, si querés, cargá su saldo
          actual.
        </p>
      </div>

      {/* Contextual quick-select chips */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Sugeridas para {selectedCurrency.code}
        </p>
        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => {
            const active = isPresetSelected(preset.name);
            return (
              <button
                key={preset.name}
                type="button"
                aria-pressed={active}
                onClick={() => handleTogglePreset(preset.name)}
                className={cn(
                  'inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-full border text-sm font-medium transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active
                    ? 'border-primary bg-primary text-primary-foreground shadow-brand-glow-sm'
                    : 'border-border bg-card text-foreground hover:bg-muted',
                )}
              >
                <PresetIcon iconKey={preset.iconKey} />
                <span>{preset.name}</span>
                {active && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom account input */}
      <div className="space-y-2">
        <label
          htmlFor="custom-account-name"
          className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
        >
          Agregar otra cuenta
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="custom-account-name"
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustomAccount();
              }
            }}
            placeholder="Ej. Caja de ahorro, PayPal, Billetera..."
            className="flex-1 min-h-11 rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <button
            type="button"
            onClick={handleAddCustomAccount}
            className="inline-flex items-center justify-center gap-1.5 min-h-11 px-4 py-2 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 font-semibold text-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-4 h-4" />
            <span>Agregar cuenta</span>
          </button>
        </div>
      </div>

      {/* Selected accounts list */}
      {accounts.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Cuentas seleccionadas ({accounts.length})
            </span>
            <span className="text-xs text-muted-foreground">Saldo inicial opcional</span>
          </div>

          <div className="space-y-2.5">
            {accounts.map((acc) => (
              <div
                key={acc.localId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-border bg-card-tint/60 p-3"
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-sm font-semibold text-foreground truncate">{acc.name}</span>
                  <button
                    type="button"
                    aria-label={`Eliminar ${acc.name}`}
                    onClick={() => handleRemoveAccount(acc.localId)}
                    className="sm:hidden inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-destructive hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-2 sm:w-64">
                  <div className="relative flex-1 flex items-center">
                    <span className="absolute left-3 text-xs font-semibold text-muted-foreground pointer-events-none">
                      {selectedCurrency.symbol}
                    </span>
                    <input
                      type="text"
                      inputMode={inputMode}
                      aria-label={`Saldo inicial de ${acc.name}`}
                      value={acc.balanceInput}
                      onChange={(e) => handleUpdateBalance(acc.localId, e.target.value)}
                      placeholder="0"
                      className="w-full min-h-11 rounded-lg border border-input bg-background pl-10 pr-3 py-2 text-right text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Eliminar ${acc.name}`}
                    onClick={() => handleRemoveAccount(acc.localId)}
                    className="hidden sm:inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-destructive hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Live total assets preview */}
      <div className="rounded-xl border border-border bg-secondary/70 p-4 flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-secondary-foreground">
          Total de activos iniciales
        </span>
        <span
          data-testid="onboarding-total-assets-preview"
          className="text-lg sm:text-xl font-bold tracking-tight tabular-nums text-foreground text-right"
        >
          {formatCurrency(totalAssets, selectedCurrency)}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          {error}
        </div>
      )}

      {/* Actions */}
      <div className="flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3 pt-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2.5 rounded-lg bg-secondary text-secondary-foreground hover:bg-secondary/80 font-semibold text-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Volver</span>
        </button>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            onClick={onSkipZero}
            className="inline-flex items-center justify-center min-h-11 px-4 py-2.5 rounded-lg border border-border bg-background hover:bg-muted text-foreground font-semibold text-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {`Omitir y empezar en ${selectedCurrency.symbol}0`}
          </button>

          <button
            type="button"
            onClick={handleContinueClick}
            className="inline-flex items-center justify-center gap-2 min-h-11 px-6 py-2.5 rounded-lg bg-brand-gradient text-white font-semibold text-sm shadow-brand-glow-sm hover:opacity-95 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span>Continuar</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </section>
  );
}
