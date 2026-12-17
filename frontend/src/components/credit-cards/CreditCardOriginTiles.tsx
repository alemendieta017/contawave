'use client';

import React from 'react';
import { Banknote, Landmark, ReceiptText } from 'lucide-react';
import { CreditCardCounterpartType } from '@sistema-contable/shared';
import { cn, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';

export interface CreditCardOriginTilesProps {
  value: CreditCardCounterpartType;
  onChange: (next: CreditCardCounterpartType) => void;
  accountId: string;
  onAccountChange: (accountId: string) => void;
  accounts: AccountOption[];
  baseCurrency?: CurrencyInfo;
  mode?: 'ONBOARDING' | 'STATEMENT_ADJUSTMENT';
  deltaSign?: 'INCREASE' | 'DECREASE';
}

export function CreditCardOriginTiles({
  value,
  onChange,
  accountId,
  onAccountChange,
  accounts,
  baseCurrency,
  mode = 'ONBOARDING',
  deltaSign = 'INCREASE',
}: CreditCardOriginTilesProps) {
  const isDecrease = mode === 'STATEMENT_ADJUSTMENT' && deltaSign === 'DECREASE';

  const cashTitle =
    mode === 'STATEMENT_ADJUSTMENT'
      ? isDecrease
        ? 'Pagué desde mi cuenta'
        : 'Ingresó a mi cuenta'
      : 'Ingresó a mi cuenta';

  const cashDesc =
    mode === 'STATEMENT_ADJUSTMENT'
      ? isDecrease
        ? 'Descuenta el pago de Caja o Banco'
        : 'Registra el ingreso en Caja o Banco'
      : 'Contrapartida en Caja o Banco';

  const categoryTitle =
    mode === 'STATEMENT_ADJUSTMENT'
      ? isDecrease
        ? 'Reintegro o descuento'
        : 'Gasto no registrado'
      : 'Categoría de gasto';

  const categoryDesc =
    mode === 'STATEMENT_ADJUSTMENT'
      ? isDecrease
        ? 'Bonificación o devolución de comercio'
        : 'Impuestos, intereses o consumos del ciclo'
      : 'Imputa el saldo a una categoría';

  const capitalDesc =
    mode === 'STATEMENT_ADJUSTMENT'
      ? 'Cuadra el saldo sin mover caja ni gastos'
      : 'No afecta caja ni resultados del mes';

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => onChange('CASH_TRANSFER')}
          className={cn(
            'flex flex-col items-start gap-1 p-3 min-h-11 rounded-xl border text-left transition cursor-pointer',
            value === 'CASH_TRANSFER'
              ? 'border-primary bg-secondary text-foreground ring-2 ring-ring/20'
              : 'border-border bg-card text-muted-foreground hover:bg-muted/50',
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Banknote className="w-4 h-4 text-primary shrink-0" />
            <span>{cashTitle}</span>
          </div>
          <span className="text-xs text-muted-foreground leading-snug">{cashDesc}</span>
        </button>

        <button
          type="button"
          onClick={() => onChange('CATEGORY')}
          className={cn(
            'flex flex-col items-start gap-1 p-3 min-h-11 rounded-xl border text-left transition cursor-pointer',
            value === 'CATEGORY'
              ? 'border-primary bg-secondary text-foreground ring-2 ring-ring/20'
              : 'border-border bg-card text-muted-foreground hover:bg-muted/50',
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <ReceiptText className="w-4 h-4 text-primary shrink-0" />
            <span>{categoryTitle}</span>
          </div>
          <span className="text-xs text-muted-foreground leading-snug">{categoryDesc}</span>
        </button>

        <button
          type="button"
          onClick={() => onChange('CAPITAL_ADJUSTMENT')}
          className={cn(
            'flex flex-col items-start gap-1 p-3 min-h-11 rounded-xl border text-left transition cursor-pointer',
            value === 'CAPITAL_ADJUSTMENT'
              ? 'border-primary bg-secondary text-foreground ring-2 ring-ring/20'
              : 'border-border bg-card text-muted-foreground hover:bg-muted/50',
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Landmark className="w-4 h-4 text-primary shrink-0" />
            <span>Ajuste contra Capital</span>
          </div>
          <span className="text-xs text-muted-foreground leading-snug">{capitalDesc}</span>
        </button>
      </div>

      {value === 'CASH_TRANSFER' && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={accountId}
          onSelect={(acc) => onAccountChange(acc.id)}
          filterMode="CASH_BANK"
          label="Cuenta de Caja o Banco"
          placeholder="Seleccionar cuenta líquida..."
          baseCurrency={baseCurrency}
        />
      )}

      {value === 'CATEGORY' && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={accountId}
          onSelect={(acc) => onAccountChange(acc.id)}
          allowedTypes={['EXPENSE', 'INCOME']}
          label="Categoría contable"
          placeholder="Seleccionar categoría de gasto o ingreso..."
          baseCurrency={baseCurrency}
        />
      )}
    </div>
  );
}
