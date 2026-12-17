'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { getCurrencyInputMode } from './currency-detection';

export interface OnboardingErrorBannerProps {
  message: string | null | undefined;
}

export function OnboardingErrorBanner({ message }: OnboardingErrorBannerProps) {
  if (!message) {
    return null;
  }

  return (
    <div
      role="alert"
      className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
    >
      {message}
    </div>
  );
}

export interface CurrencyAmountInputProps {
  id?: string;
  symbol: string;
  decimalPlaces: number;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export function CurrencyAmountInput({
  id,
  symbol,
  decimalPlaces,
  value,
  onChange,
  placeholder = '0',
  ariaLabel,
  className,
}: CurrencyAmountInputProps) {
  return (
    <div className={cn('relative flex items-center', className)}>
      <span className="absolute left-3 text-xs font-semibold text-muted-foreground pointer-events-none">
        {symbol}
      </span>
      <input
        id={id}
        type="text"
        inputMode={getCurrencyInputMode(decimalPlaces)}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-h-11 rounded-lg border border-input bg-background pl-10 pr-3 py-2 text-right text-sm font-medium tabular-nums text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  );
}
