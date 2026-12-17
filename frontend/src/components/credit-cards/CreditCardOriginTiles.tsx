'use client';

import React from 'react';
import { Banknote, Landmark, ReceiptText } from 'lucide-react';
import { CreditCardCounterpartType } from '@sistema-contable/shared';
import { cn, type CurrencyInfo } from '../../lib/utils';
import type { AccountOption } from '../../types/account';
import AccountPickerSheet from '../transactions/AccountPickerSheet';
import { CC_TILE_ACTIVE, CC_TILE_INACTIVE } from './credit-card-ui';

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
      : 'Desde Caja o Banco';

  const cashDesc =
    mode === 'STATEMENT_ADJUSTMENT'
      ? isDecrease
        ? 'Descuenta el pago de tu cuenta bancaria o efectivo'
        : 'Registra el movimiento en tu cuenta bancaria o efectivo'
      : 'Afecta tu saldo en Caja o Banco';

  const categoryTitle =
    mode === 'STATEMENT_ADJUSTMENT'
      ? isDecrease
        ? 'Reintegro o descuento'
        : 'Gasto no registrado'
      : 'Categoría de gasto';

  const categoryDesc =
    mode === 'STATEMENT_ADJUSTMENT'
      ? isDecrease
        ? 'Bonificación o devolución del comercio'
        : 'Impuestos, intereses o consumos del período'
      : 'Registra el saldo en una categoría';

  const capitalTitle = mode === 'STATEMENT_ADJUSTMENT' ? 'Ajuste de saldo' : 'Saldo inicial';

  const capitalDesc =
    mode === 'STATEMENT_ADJUSTMENT'
      ? 'Ajusta la diferencia sin mover caja ni gastos'
      : 'No afecta tus saldos ni gastos del mes';

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <button
          type="button"
          onClick={() => onChange('CASH_TRANSFER')}
          className={cn(
            'flex flex-col items-start gap-1 p-3 min-h-11 rounded-xl border text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === 'CASH_TRANSFER' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Banknote className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{cashTitle}</span>
          </div>
          <span className="text-xs text-muted-foreground leading-snug">{cashDesc}</span>
        </button>

        <button
          type="button"
          onClick={() => onChange('CATEGORY')}
          className={cn(
            'flex flex-col items-start gap-1 p-3 min-h-11 rounded-xl border text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === 'CATEGORY' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <ReceiptText className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{categoryTitle}</span>
          </div>
          <span className="text-xs text-muted-foreground leading-snug">{categoryDesc}</span>
        </button>

        <button
          type="button"
          onClick={() => onChange('CAPITAL_ADJUSTMENT')}
          className={cn(
            'flex flex-col items-start gap-1 p-3 min-h-11 rounded-xl border text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === 'CAPITAL_ADJUSTMENT' ? CC_TILE_ACTIVE : CC_TILE_INACTIVE,
          )}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Landmark className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>{capitalTitle}</span>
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
          label="Cuenta bancaria o efectivo"
          placeholder="Seleccionar cuenta..."
          baseCurrency={baseCurrency}
        />
      )}

      {value === 'CATEGORY' && (
        <AccountPickerSheet
          accounts={accounts}
          selectedAccountId={accountId}
          onSelect={(acc) => onAccountChange(acc.id)}
          allowedTypes={['EXPENSE', 'INCOME']}
          label="Categoría"
          placeholder="Seleccionar categoría de gasto o ingreso..."
          baseCurrency={baseCurrency}
        />
      )}
    </div>
  );
}
