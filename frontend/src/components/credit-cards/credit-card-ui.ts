import {
  CreditCardInstallmentPlanStatus,
  CreditCardMovementKind,
  CreditCardStatementDerivedStatus,
} from '@sistema-contable/shared';

export const CC_BTN_PRIMARY =
  'inline-flex items-center justify-center gap-2 min-h-11 px-4 py-2 rounded-lg bg-brand-gradient text-white text-xs font-semibold shadow-brand-glow-sm hover:opacity-95 transition cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const CC_BTN_TONAL =
  'inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 py-2 rounded-lg border border-indigo-200 dark:border-indigo-800/70 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 text-xs font-semibold transition cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const CC_BTN_SECONDARY =
  'inline-flex items-center justify-center gap-1.5 min-h-11 px-3.5 py-2 rounded-lg border border-border bg-card text-foreground hover:bg-muted text-xs font-semibold transition cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const CC_BTN_DESTRUCTIVE_OUTLINE =
  'inline-flex items-center justify-center gap-1.5 min-h-11 px-3 py-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-card text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold transition cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

export const CC_INPUT_CLASS =
  'w-full min-h-11 rounded-lg border border-border bg-slate-50/70 dark:bg-slate-950/50 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring transition';

export const CC_MODAL_OVERLAY =
  'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-0 sm:p-4';

export const CC_MODAL_CARD =
  'bg-card text-card-foreground border border-border rounded-t-2xl sm:rounded-xl w-full max-h-full flex flex-col overflow-hidden shadow-2xl';

export const CC_ICON_BADGE =
  'w-9 h-9 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0';

export const CC_TILE_ACTIVE =
  'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-500/20';

export const CC_TILE_INACTIVE =
  'border-border bg-card text-muted-foreground hover:bg-muted/50 hover:text-foreground';

export const CC_CHIP_ACTIVE =
  'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300';

export const CC_CHIP_INACTIVE =
  'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground';

export function formatCardDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(iso);
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function getCreditCardErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === 'string' && msg.trim().length > 0) {
      return msg;
    }
  }
  return fallback;
}

export function formatCardDateDayMonth(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(iso);
  return `${match[3]}/${match[2]}`;
}

export function getStatementStatusBadgeMeta(status: CreditCardStatementDerivedStatus): {
  label: string;
  shortLabel: string;
  badgeClass: string;
} {
  switch (status) {
    case 'OPEN':
      return {
        label: 'En curso',
        shortLabel: 'En curso',
        badgeClass:
          'bg-indigo-50/80 text-indigo-700 border-indigo-200/80 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60',
      };
    case 'INACTIVE':
      return {
        label: 'Sin actividad',
        shortLabel: 'Sin actividad',
        badgeClass: 'bg-muted/70 text-muted-foreground border-border/70',
      };
    case 'PENDING_CLOSE':
      return {
        label: 'Pendiente de cierre',
        shortLabel: 'Pendiente',
        badgeClass:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      };
    case 'CLOSED':
      return {
        label: 'Cerrado',
        shortLabel: 'Cerrado',
        badgeClass:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      };
    case 'CLOSED_BY_CATCHUP':
      return {
        label: 'Cerrado',
        shortLabel: 'Cerrado',
        badgeClass: 'bg-muted/70 text-muted-foreground border-border/70',
      };
    case 'NEEDS_REVIEW':
      return {
        label: 'Requiere revisión',
        shortLabel: 'Revisar',
        badgeClass:
          'bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700',
      };
  }
}

export function getStatementPrimaryCtaLabel(
  status: CreditCardStatementDerivedStatus,
  pendingCount: number,
): string {
  if (status === 'NEEDS_REVIEW') return 'Revisar extracto';
  if (status === 'CLOSED' || status === 'CLOSED_BY_CATCHUP') return 'Ajustar extracto';
  if (pendingCount >= 2 && status === 'PENDING_CLOSE') return 'Cerrar último extracto';
  return 'Cerrar extracto';
}

export function getMovementKindBadgeMeta(kind: CreditCardMovementKind): {
  label: string;
  badgeClass: string;
} {
  switch (kind) {
    case 'OPENING_BALANCE':
      return {
        label: 'Saldo inicial',
        badgeClass: 'bg-muted/70 text-foreground border-border/70',
      };
    case 'PURCHASE':
      return {
        label: 'Compra',
        badgeClass: 'bg-muted/70 text-foreground border-border/70',
      };
    case 'INSTALLMENT_PRINCIPAL':
      return {
        label: 'Cuota (capital)',
        badgeClass:
          'bg-indigo-50/70 text-indigo-700 border-indigo-200/70 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/60',
      };
    case 'INSTALLMENT_INTEREST':
      return {
        label: 'Cuota (interés)',
        badgeClass: 'bg-muted/70 text-muted-foreground border-border/70',
      };
    case 'PAYMENT':
      return {
        label: 'Pago',
        badgeClass:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      };
    case 'REFUND':
    case 'PLAN_REFUND':
      return {
        label: 'Reintegro',
        badgeClass:
          'bg-emerald-50/70 text-emerald-700 border-emerald-200/80 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800/50',
      };
    case 'CLOSING_CHARGE':
    case 'PLAN_DECAY_FEE':
      return {
        label: 'Cargo bancario',
        badgeClass: 'bg-muted/70 text-muted-foreground border-border/70',
      };
    case 'BALANCE_ADJUSTMENT':
      return {
        label: 'Ajuste de saldo',
        badgeClass: 'bg-muted/70 text-muted-foreground border-border/70',
      };
    case 'PLAN_DECAY':
      return {
        label: 'Adelanto de cuotas',
        badgeClass:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      };
  }
}

export function getInstallmentPlanStatusBadgeMeta(status: CreditCardInstallmentPlanStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'ACTIVE':
      return {
        label: 'En curso',
        badgeClass:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      };
    case 'DECAYED':
      return {
        label: 'Adelantado',
        badgeClass:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      };
    case 'REFUNDED':
      return {
        label: 'Anulado',
        badgeClass: 'bg-muted/70 text-muted-foreground border-border/70',
      };
  }
}

export type MovementFilterTab =
  | 'ALL'
  | 'PURCHASES'
  | 'INSTALLMENTS'
  | 'PAYMENTS'
  | 'REFUNDS'
  | 'CHARGES';

export function matchesMovementFilter(
  kind: CreditCardMovementKind,
  filter: MovementFilterTab,
): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'PURCHASES') return kind === 'PURCHASE' || kind === 'OPENING_BALANCE';
  if (filter === 'INSTALLMENTS') {
    return (
      kind === 'INSTALLMENT_PRINCIPAL' || kind === 'INSTALLMENT_INTEREST' || kind === 'PLAN_DECAY'
    );
  }
  if (filter === 'PAYMENTS') return kind === 'PAYMENT';
  if (filter === 'REFUNDS') return kind === 'REFUND' || kind === 'PLAN_REFUND';
  if (filter === 'CHARGES') {
    return kind === 'CLOSING_CHARGE' || kind === 'PLAN_DECAY_FEE' || kind === 'BALANCE_ADJUSTMENT';
  }
  return true;
}

export function getTodayLocalIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
