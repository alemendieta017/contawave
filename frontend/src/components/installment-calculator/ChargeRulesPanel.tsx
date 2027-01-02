'use client';

import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { PlanChargeKind, PlanChargeRule } from '@sistema-contable/shared';
import { cn, formatCurrency } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { MoneyInput } from '../ui/MoneyInput';
import {
  CC_BTN_PRIMARY,
  CC_BTN_SECONDARY,
  CC_BTN_TONAL,
  CC_INPUT_CLASS,
} from '../credit-cards/credit-card-ui';
import { PlanField, PlanSegmented } from './PlanControls';
import type { UnifiedPlanCurrency } from './types';

interface ChargeRulesPanelProps {
  charges: readonly PlanChargeRule[];
  accounts: AccountOption[];
  currency: UnifiedPlanCurrency;
  onAdd: (charge: PlanChargeRule) => void;
  onRemove: (chargeId: string) => void;
}

export function ChargeRulesPanel({
  charges,
  accounts,
  currency,
  onAdd,
  onRemove,
}: ChargeRulesPanelProps) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [kind, setKind] = useState<PlanChargeKind>('fixed');
  const [value, setValue] = useState<number>(0);
  const [pctDraft, setPctDraft] = useState('');
  const [included, setIncluded] = useState(true);
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const money = (v: number) => formatCurrency(v, currency);

  const resetForm = () => {
    setName('');
    setKind('fixed');
    setValue(0);
    setPctDraft('');
    setIncluded(true);
    setCategoryId('');
    setError(null);
    setOpen(false);
  };

  const handleSubmit = () => {
    if (!categoryId) {
      setError('Elegí una categoría de gasto para el cargo.');
      return;
    }
    const resolvedValue =
      kind === 'pct' ? Number(pctDraft.replace(',', '.')) || 0 : Math.max(0, Number(value || 0));

    onAdd({
      id: `chg_${Date.now()}_${charges.length}`,
      name: name.trim() || 'Cargo',
      kind,
      value: resolvedValue,
      included,
      expenseAccountId: categoryId,
    });
    resetForm();
  };

  return (
    <div className="space-y-2">
      {charges.map((c) => (
        <div
          key={c.id}
          className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-2 text-xs"
        >
          <span className="min-w-0">
            <strong className="text-foreground">{c.name}</strong>{' '}
            <span className="text-muted-foreground tabular-nums">
              {c.kind === 'pct' ? `${c.value}% del saldo` : money(c.value)}
              {c.kind === 'variable' ? ' aprox.' : ''} · {c.included ? 'en la cuota' : 'aparte'}
            </span>
          </span>
          <button
            type="button"
            aria-label={`Quitar ${c.name}`}
            onClick={() => onRemove(c.id)}
            className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}

      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className={cn(CC_BTN_TONAL, 'w-full')}>
          <Plus className="h-4 w-4" /> Agregar cargo del banco
        </button>
      ) : (
        <div className="space-y-3 rounded-xl border border-border bg-card p-3">
          <PlanField label="Nombre del cargo">
            <input
              aria-label="Nombre del cargo"
              className={CC_INPUT_CLASS}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Seguro, IVA, gasto administrativo…"
            />
          </PlanField>

          <AccountPickerSheet
            accounts={accounts}
            selectedAccountId={categoryId || undefined}
            onSelect={(a) => {
              setCategoryId(a.id);
              setError(null);
            }}
            filterMode="EXPENSES"
            label="Categoría"
            placeholder="Elegir categoría…"
            baseCurrency={currency}
            prioritizeFinancialExpenses
          />

          <PlanSegmented
            ariaLabel="Tipo de cargo"
            value={kind}
            onChange={(nextKind) => {
              setKind(nextKind);
              setError(null);
            }}
            options={[
              { id: 'fixed', label: 'Fijo' },
              { id: 'pct', label: '% del saldo' },
              { id: 'variable', label: 'Varía' },
            ]}
          />

          <PlanField
            label={
              {
                pct: '% mensual sobre el saldo',
                variable: 'Monto aproximado',
                fixed: 'Monto por mes',
              }[kind]
            }
          >
            {kind === 'pct' ? (
              <input
                aria-label="Porcentaje mensual sobre el saldo"
                className={cn(CC_INPUT_CLASS, 'text-right tabular-nums')}
                inputMode="decimal"
                placeholder="0"
                value={pctDraft}
                onFocus={(e) => {
                  if (e.currentTarget.value === '0') e.currentTarget.select();
                }}
                onChange={(e) =>
                  setPctDraft(
                    e.target.value
                      .replace(',', '.')
                      .replace(/[^\d.]/g, '')
                      .replace(/^0+(?=\d)/, ''),
                  )
                }
              />
            ) : (
              <MoneyInput
                aria-label={kind === 'variable' ? 'Monto aproximado' : 'Monto por mes'}
                currencySymbol={currency.symbol}
                decimalPlaces={currency.decimalPlaces}
                value={value || ''}
                placeholder="—"
                onFocus={(e) => {
                  if (e.currentTarget.value === '0') e.currentTarget.select();
                }}
                onValueChange={(_, n) => setValue(n ?? 0)}
                className={cn(CC_INPUT_CLASS, 'pl-9 text-right tabular-nums')}
              />
            )}
          </PlanField>

          <PlanSegmented
            ariaLabel="Relación con la cuota"
            value={included ? 'in' : 'out'}
            onChange={(v) => setIncluded(v === 'in')}
            options={[
              { id: 'in', label: 'Ya está en la cuota' },
              { id: 'out', label: 'Se paga aparte' },
            ]}
          />

          {error && <p className="text-xs font-semibold text-destructive">{error}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={resetForm} className={CC_BTN_SECONDARY}>
              Cancelar
            </button>
            <button type="button" onClick={handleSubmit} className={CC_BTN_PRIMARY}>
              Agregar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
