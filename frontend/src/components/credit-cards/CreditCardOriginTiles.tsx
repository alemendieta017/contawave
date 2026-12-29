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

function getOriginTileCopy(
  mode: 'ONBOARDING' | 'STATEMENT_ADJUSTMENT',
  deltaSign: 'INCREASE' | 'DECREASE',
) {
  if (mode !== 'STATEMENT_ADJUSTMENT') {
    return {
      cashTitle: 'Desde Caja o Banco',
      cashDesc: 'Afecta tu saldo en Caja o Banco',
      categoryTitle: 'Categoría de gasto',
      categoryDesc: 'Registra el saldo en una categoría',
      capitalTitle: 'Saldo inicial',
      capitalDesc: 'No afecta tus saldos ni gastos del mes',
    };
  }

  if (deltaSign === 'DECREASE') {
    return {
      cashTitle: 'Pagué desde mi cuenta',
      cashDesc: 'Descuenta el pago de tu cuenta bancaria o efectivo',
      categoryTitle: 'Reintegro o descuento',
      categoryDesc: 'Bonificación o devolución del comercio',
      capitalTitle: 'Ajuste de saldo',
      capitalDesc: 'Ajusta la diferencia sin mover caja ni gastos',
    };
  }

  return {
    cashTitle: 'Ingresó a mi cuenta',
    cashDesc: 'Registra el movimiento en tu cuenta bancaria o efectivo',
    categoryTitle: 'Gasto no registrado',
    categoryDesc: 'Impuestos, intereses o consumos del período',
    capitalTitle: 'Ajuste de saldo',
    capitalDesc: 'Ajusta la diferencia sin mover caja ni gastos',
  };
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
  const { cashTitle, cashDesc, categoryTitle, categoryDesc, capitalTitle, capitalDesc } =
    getOriginTileCopy(mode, deltaSign);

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
