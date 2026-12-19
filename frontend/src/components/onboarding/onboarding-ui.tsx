'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { MoneyInput } from '@/components/ui/MoneyInput';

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
    <MoneyInput
      id={id}
      currencySymbol={symbol}
      decimalPlaces={decimalPlaces}
      allowNegative
      aria-label={ariaLabel}
      value={value}
      onValueChange={(raw) => onChange(raw)}
      placeholder={placeholder}
      wrapperClassName={className}
      className={cn(
        'w-full min-h-11 rounded-lg border border-input bg-background pl-10 pr-3 py-2 text-right text-sm font-medium text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    />
  );
}
