'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Banknote,
  Building2,
  CreditCard,
  PiggyBank,
  Plus,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  CurrencySummary,
  ONBOARDING_ACCOUNT_PRESETS,
  OnboardingAccountIconKey,
  OnboardingAccountPreset,
} from '@sistema-contable/shared';
import { formatCurrency } from '@/lib/utils';
import { createLocalId, parseAmountInput } from './currency-detection';
import { CurrencyAmountInput, OnboardingErrorBanner } from './onboarding-ui';

export interface OnboardingAccountDraft {
  localId: string;
  name: string;
  balanceInput: string;
  iconKey?: OnboardingAccountIconKey;
}

export interface StepMoneyAccountsProps {
  selectedCurrency: CurrencySummary;
  accounts: OnboardingAccountDraft[];
  onChangeAccounts: (accounts: OnboardingAccountDraft[]) => void;
  onBack: () => void;
  onSkipZero: () => void;
  onContinue: () => void;
}

function PresetIcon({ iconKey }: { iconKey?: OnboardingAccountIconKey }) {
  switch (iconKey) {
    case 'cash':
      return <Banknote className="w-4 h-4 shrink-0" />;
    case 'bank':
      return <Building2 className="w-4 h-4 shrink-0" />;
    case 'card':
      return <CreditCard className="w-4 h-4 shrink-0" />;
    case 'savings':
      return <PiggyBank className="w-4 h-4 shrink-0" />;
    case 'investment':
      return <TrendingUp className="w-4 h-4 shrink-0" />;
    case 'wallet':
    default:
      return <Wallet className="w-4 h-4 shrink-0" />;
  }
}

function buildUniqueAccountName(
  baseName: string,
  existingAccounts: readonly OnboardingAccountDraft[],
): string {
  const existingNames = new Set(
    existingAccounts.map((acc) => acc.name.trim().toLowerCase()).filter(Boolean),
  );

  if (!existingNames.has(baseName.toLowerCase())) {
    return baseName;
  }

  let suffix = 2;
  while (existingNames.has(`${baseName} ${suffix}`.toLowerCase())) {
    suffix += 1;
  }
  return `${baseName} ${suffix}`;
}

export default function StepMoneyAccounts({
  selectedCurrency,
  accounts,
  onChangeAccounts,
  onBack,
  onSkipZero,
  onContinue,
}: StepMoneyAccountsProps) {
  const [error, setError] = useState('');
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
  const nameInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  useEffect(() => {
    if (!pendingFocusId) return;
    const input = nameInputRefs.current[pendingFocusId];
    if (input) {
      input.focus();
      setPendingFocusId(null);
    }
  }, [accounts, pendingFocusId]);

  const handleAddPreset = (preset: OnboardingAccountPreset) => {
    setError('');
    const localId = createLocalId('acc');
    const uniqueName = buildUniqueAccountName(preset.name, accounts);

    onChangeAccounts([
      ...accounts,
      {
        localId,
        name: uniqueName,
        balanceInput: '',
        iconKey: preset.iconKey,
      },
    ]);
    setPendingFocusId(localId);
  };

  const handleAddCustomAccount = () => {
    setError('');
    const localId = createLocalId('acc');

    onChangeAccounts([
      ...accounts,
      {
        localId,
        name: '',
        balanceInput: '',
        iconKey: 'wallet',
      },
    ]);
    setPendingFocusId(localId);
  };

  const handleUpdateName = (localId: string, name: string) => {
    setError('');
    onChangeAccounts(accounts.map((acc) => (acc.localId === localId ? { ...acc, name } : acc)));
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
    const parsed = parseAmountInput(acc.balanceInput, selectedCurrency.decimalPlaces);
    if (Number.isNaN(parsed) || parsed < 0) return sum;
    return sum + parsed;
  }, 0);

  const handleContinueClick = () => {
    const seenNames = new Set<string>();

    for (const acc of accounts) {
      const trimmedName = acc.name.trim();
      if (!trimmedName) {
        setError('Ingresá un nombre para todas las cuentas o eliminá las vacías.');
        setPendingFocusId(acc.localId);
        return;
      }

      const normalized = trimmedName.toLowerCase();
      if (seenNames.has(normalized)) {
        setError(`Ya tenés más de una cuenta llamada "${trimmedName}". Usá nombres distintos.`);
        setPendingFocusId(acc.localId);
        return;
      }
      seenNames.add(normalized);

      const parsed = parseAmountInput(acc.balanceInput, selectedCurrency.decimalPlaces);
      if (Number.isNaN(parsed) || parsed < 0) {
        setError(`El saldo inicial de "${trimmedName}" debe ser un número mayor o igual a 0.`);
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
          Agregá tus cuentas o billeteras en {selectedCurrency.code}, poneles el nombre que
          prefieras y, si querés, cargá su saldo actual.
        </p>
      </div>

      {/* Universal quick-add account type chips */}
      <div className="space-y-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Agregá tus cuentas
        </p>
        <div className="flex flex-wrap gap-2">
          {ONBOARDING_ACCOUNT_PRESETS.map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => handleAddPreset(preset)}
              className="inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-full border border-border bg-card text-foreground hover:bg-muted text-sm font-medium transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <PresetIcon iconKey={preset.iconKey} />
              <span>{preset.name}</span>
              <Plus className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
            </button>
          ))}

          <button
            type="button"
            onClick={handleAddCustomAccount}
            className="inline-flex items-center gap-2 min-h-11 px-4 py-2 rounded-full border border-dashed border-ring/40 bg-secondary/50 text-accent-foreground hover:bg-secondary/80 text-sm font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Plus className="w-4 h-4 shrink-0 text-accent-foreground" />
            <span>Otra cuenta</span>
          </button>
        </div>
      </div>

      {/* Empty state or editable accounts list */}
      {accounts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 p-4 text-center">
          <p className="text-sm text-muted-foreground">
            Elegí un tipo arriba o tocá{' '}
            <span className="font-semibold text-foreground">Otra cuenta</span> para empezar. Podés
            agregar varias del mismo tipo y renombrarlas como quieras.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Tus cuentas ({accounts.length})
            </span>
            <span className="text-xs text-muted-foreground">
              Podés editar el nombre y el saldo inicial (opcional)
            </span>
          </div>

          <div className="space-y-2.5">
            {accounts.map((acc, index) => {
              const displayLabel = acc.name.trim() || `cuenta ${index + 1}`;
              return (
                <div
                  key={acc.localId}
                  className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-border bg-card-tint/60 p-3"
                >
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <span
                      aria-hidden="true"
                      className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-muted text-muted-foreground shrink-0"
                    >
                      <PresetIcon iconKey={acc.iconKey} />
                    </span>

                    <input
                      ref={(el) => {
                        nameInputRefs.current[acc.localId] = el;
                      }}
                      type="text"
                      value={acc.name}
                      onChange={(e) => handleUpdateName(acc.localId, e.target.value)}
                      aria-label={`Nombre de la cuenta ${index + 1}`}
                      placeholder="Ej. Mi banco, Efectivo, Ahorros..."
                      className="flex-1 min-w-0 min-h-11 rounded-lg border border-input bg-background px-3 py-2 text-sm font-medium text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />

                    <button
                      type="button"
                      aria-label={`Eliminar ${displayLabel}`}
                      onClick={() => handleRemoveAccount(acc.localId)}
                      className="sm:hidden inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-destructive hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 sm:w-56 shrink-0">
                    <CurrencyAmountInput
                      symbol={selectedCurrency.symbol}
                      decimalPlaces={selectedCurrency.decimalPlaces}
                      ariaLabel={`Saldo inicial de ${displayLabel}`}
                      value={acc.balanceInput}
                      onChange={(val) => handleUpdateBalance(acc.localId, val)}
                      placeholder="0"
                      className="flex-1"
                    />
                    <button
                      type="button"
                      aria-label={`Eliminar ${displayLabel}`}
                      onClick={() => handleRemoveAccount(acc.localId)}
                      className="hidden sm:inline-flex items-center justify-center min-h-11 min-w-11 rounded-lg text-muted-foreground hover:text-destructive hover:bg-muted transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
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

      <OnboardingErrorBanner message={error} />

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
