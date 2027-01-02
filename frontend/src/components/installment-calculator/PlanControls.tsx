'use client';

import React, { useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cn } from '../../lib/utils';
import { CC_BTN_SECONDARY, CC_INPUT_CLASS } from '../credit-cards/credit-card-ui';

export function PlanSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T | '';
  options: Array<{ id: T; label: string }>;
  onChange: (v: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex gap-1 rounded-xl border border-border bg-muted/70 p-1"
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'min-h-11 flex-1 rounded-lg px-3 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            value === o.id
              ? 'bg-card text-accent-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function PlanField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="block space-y-1.5">
      <span className="block text-xs font-semibold text-foreground">{label}</span>
      {children}
    </div>
  );
}

export function PlanStepper({
  onStep,
  decrementLabel = 'Bajar',
  incrementLabel = 'Subir',
  children,
}: {
  onStep: (dir: 1 | -1) => void;
  decrementLabel?: string;
  incrementLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={decrementLabel}
        onClick={() => onStep(-1)}
        className={cn(CC_BTN_SECONDARY, 'min-w-11 px-0')}
      >
        <Minus className="h-4 w-4" />
      </button>
      <div className="min-w-0 flex-1">{children}</div>
      <button
        type="button"
        aria-label={incrementLabel}
        onClick={() => onStep(1)}
        className={cn(CC_BTN_SECONDARY, 'min-w-11 px-0')}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function LeverField({
  label,
  auto,
  children,
}: {
  label: string;
  auto: boolean;
  children: (inputClass: string) => React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex min-h-5 items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">{label}</span>
        {auto && (
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-2xs font-bold text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            Auto
          </span>
        )}
      </div>
      {children(
        cn(
          CC_INPUT_CLASS,
          'text-lg font-bold tracking-tight tabular-nums',
          auto &&
            'border-dashed border-indigo-400 bg-card-tint text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300',
        ),
      )}
    </div>
  );
}

export function RateInput({
  value,
  auto,
  className,
  onChange,
}: {
  value: number | '';
  auto: boolean;
  className: string;
  onChange: (value: number, empty: boolean) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (value === '' ? '' : String(value));

  return (
    <input
      aria-label="Tasa anual"
      placeholder="—"
      className={cn(className, 'text-center')}
      inputMode="decimal"
      value={shown}
      onFocus={(e) => {
        if (auto || e.currentTarget.value === '0') {
          e.currentTarget.select();
        }
      }}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        const sanitized = e.target.value
          .replace(',', '.')
          .replace(/[^\d.]/g, '')
          .replace(/^0+(?=\d)/, '');
        const parts = sanitized.split('.');
        const normalized = parts.length > 2 ? `${parts[0]}.${parts.slice(1).join('')}` : sanitized;
        setDraft(normalized);
        const numeric = Number(normalized);
        onChange(Number.isFinite(numeric) && normalized !== '' ? numeric : 0, normalized === '');
      }}
    />
  );
}
