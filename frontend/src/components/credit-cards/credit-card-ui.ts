import {
  CreditCardInstallmentPlanStatus,
  CreditCardMovementKind,
  CreditCardStatementDerivedStatus,
} from '@sistema-contable/shared';

export function formatCardDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const match = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(iso);
  return `${match[3]}/${match[2]}/${match[1]}`;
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
        badgeClass: 'bg-secondary text-secondary-foreground border-border',
      };
    case 'INACTIVE':
      return {
        label: 'Sin actividad',
        shortLabel: 'Sin actividad',
        badgeClass: 'bg-muted text-muted-foreground border-border',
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
        shortLabel: 'Cerrado ✓',
        badgeClass:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      };
    case 'CLOSED_BY_CATCHUP':
      return {
        label: 'Cerrado al día',
        shortLabel: 'Cerrado al día',
        badgeClass: 'bg-muted text-muted-foreground border-border',
      };
    case 'NEEDS_REVIEW':
      return {
        label: 'Revisar cambios',
        shortLabel: 'Revisar cambios',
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
        badgeClass: 'bg-secondary text-secondary-foreground border-border',
      };
    case 'PURCHASE':
      return {
        label: 'Compra',
        badgeClass: 'bg-muted text-foreground border-border',
      };
    case 'INSTALLMENT_PRINCIPAL':
      return {
        label: 'Cuota · Capital',
        badgeClass: 'bg-secondary text-secondary-foreground border-border',
      };
    case 'INSTALLMENT_INTEREST':
      return {
        label: 'Cuota · Interés',
        badgeClass: 'bg-muted text-muted-foreground border-border',
      };
    case 'PAYMENT':
      return {
        label: 'Pago realizado',
        badgeClass:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      };
    case 'REFUND':
    case 'PLAN_REFUND':
      return {
        label: 'Reintegro',
        badgeClass: 'bg-secondary text-secondary-foreground border-border',
      };
    case 'CLOSING_CHARGE':
    case 'PLAN_DECAY_FEE':
      return {
        label: 'Cargo banco',
        badgeClass: 'bg-muted text-muted-foreground border-border',
      };
    case 'BALANCE_ADJUSTMENT':
      return {
        label: 'Ajuste de saldo',
        badgeClass: 'bg-muted text-muted-foreground border-border',
      };
    case 'PLAN_DECAY':
      return {
        label: 'Decaimiento',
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
        label: 'Vigente',
        badgeClass:
          'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60',
      };
    case 'DECAYED':
      return {
        label: 'Decaído',
        badgeClass:
          'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60',
      };
    case 'REFUNDED':
      return {
        label: 'Anulado',
        badgeClass: 'bg-muted text-muted-foreground border-border',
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
