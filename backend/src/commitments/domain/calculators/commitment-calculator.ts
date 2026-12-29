import {
  CommitmentDto,
  CommitmentFlowDirection,
  CommitmentKpiSummary,
  CommitmentOriginType,
  CommitmentStatus,
  SettlementType,
} from '@sistema-contable/shared';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
} from '../models/commitment.model';

interface SettlementRecordLike {
  id: string;
  installmentId: string;
  transactionId: string;
  journalEntryId: string;
  settlementType: SettlementType;
  amount: number;
  settledAt: string;
  createdAt?: Date | string;
}

export interface InstallmentRecordLike {
  id: string;
  commitmentId: string;
  installmentNumber: number;
  dueDate: string | null;
  amount: number;
  settlements?: SettlementRecordLike[];
}

export interface DerivedInstallmentResult {
  amount: number;
  settledAmount: number;
  pendingAmount: number;
  status: CommitmentStatus;
  activeSettlements: SettlementRecordLike[];
}

export interface DerivedCommitmentResult {
  totalAmount: number;
  settledAmount: number;
  pendingAmount: number;
  status: CommitmentStatus;
  hasNoDateInstallments: boolean;
  nextDueDate: string | null;
}

export function roundMoney(value: number): number {
  return Number(Number(value || 0).toFixed(4));
}

export function getTodayIsoDate(timezoneOffsetMinutes?: number): string {
  if (typeof timezoneOffsetMinutes === 'number' && Number.isFinite(timezoneOffsetMinutes)) {
    const shifted = new Date(Date.now() - timezoneOffsetMinutes * 60_000);
    const y = shifted.getUTCFullYear();
    const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const d = String(shifted.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildCommitmentTransactionDescription(
  direction: CommitmentFlowDirection,
  contactName: string,
  description: string,
): string {
  const prefix = direction === 'INFLOW' ? '[Cuentas por cobrar]' : '[Cuentas por pagar]';
  return `${prefix} ${contactName} — ${description.trim()}`;
}

/**
 * Calcula dinámicamente el estado y saldos de una cuota a partir de sus liquidaciones registradas.
 * Regla crítica: una cuota sin dueDate (dueDate === null) jamás pasa a estado OVERDUE.
 */
export function calculateInstallmentDerived(
  installment: InstallmentRecordLike,
  today: string = getTodayIsoDate(),
): DerivedInstallmentResult {
  const totalAmount = roundMoney(Number(installment.amount));
  const activeSettlements = Array.isArray(installment.settlements) ? installment.settlements : [];

  const settledAmount = roundMoney(
    activeSettlements.reduce((sum, s) => sum + Number(s.amount || 0), 0),
  );
  const rawPending = roundMoney(totalAmount - settledAmount);
  const pendingAmount = rawPending <= 0.0001 ? 0 : rawPending;

  let status: CommitmentStatus;
  if (pendingAmount === 0) {
    status = 'PAID';
  } else if (installment.dueDate !== null && installment.dueDate < today) {
    status = 'OVERDUE';
  } else if (settledAmount > 0.0001) {
    status = 'PARTIAL';
  } else {
    status = 'PENDING';
  }

  return {
    amount: totalAmount,
    settledAmount,
    pendingAmount,
    status,
    activeSettlements,
  };
}

/**
 * Calcula dinámicamente el estado agregado de un compromiso a partir de sus cuotas derivadas.
 */
export function calculateCommitmentDerived(
  totalAmountRaw: number,
  installments: Array<{
    dueDate: string | null;
    settledAmount: number;
    pendingAmount: number;
    status: CommitmentStatus;
  }>,
): DerivedCommitmentResult {
  const totalAmount = roundMoney(Number(totalAmountRaw));
  const settledAmount = roundMoney(installments.reduce((sum, i) => sum + i.settledAmount, 0));
  const rawPending = roundMoney(installments.reduce((sum, i) => sum + i.pendingAmount, 0));
  const pendingAmount = rawPending <= 0.0001 ? 0 : rawPending;

  const hasNoDateInstallments = installments.some((i) => i.pendingAmount > 0 && i.dueDate === null);

  const pendingDates = installments
    .filter((i) => i.pendingAmount > 0 && i.dueDate !== null)
    .map((i) => i.dueDate as string)
    .sort((a, b) => a.localeCompare(b));
  const nextDueDate = pendingDates.length > 0 ? pendingDates[0] : null;

  let status: CommitmentStatus;
  if (pendingAmount === 0) {
    status = 'PAID';
  } else if (installments.some((i) => i.pendingAmount > 0 && i.status === 'OVERDUE')) {
    status = 'OVERDUE';
  } else if (settledAmount > 0.0001) {
    status = 'PARTIAL';
  } else {
    status = 'PENDING';
  }

  return {
    totalAmount,
    settledAmount,
    pendingAmount,
    status,
    hasNoDateInstallments,
    nextDueDate,
  };
}

/**
 * Genera una etiqueta humana y libre de jerga contable para mostrar el origen del compromiso.
 */
export function buildOriginBadgeText(
  originType: CommitmentOriginType,
  categoryAccountName?: string | null,
  cashAccountName?: string | null,
): string {
  if (originType === 'CATEGORY') {
    return categoryAccountName || 'Categoría';
  }
  if (originType === 'CASH_TRANSFER') {
    return cashAccountName ? `Préstamo de dinero · ${cashAccountName}` : 'Préstamo de dinero';
  }
  return 'Ajuste patrimonial';
}

interface DerivedCommitmentSettlementView {
  settlement: CommitmentSettlement;
  amount: number;
  settledAt: string;
  cashAccountId: string | null;
  cashAccountName: string | null;
}

interface DerivedCommitmentInstallmentView {
  installment: CommitmentInstallment;
  amount: number;
  settledAmount: number;
  pendingAmount: number;
  status: CommitmentStatus;
  settlements: DerivedCommitmentSettlementView[];
}

export interface DerivedCommitmentView {
  originBadgeText: string;
  totalAmount: number;
  settledAmount: number;
  pendingAmount: number;
  status: CommitmentStatus;
  hasNoDateInstallments: boolean;
  nextDueDate: string | null;
  installments: DerivedCommitmentInstallmentView[];
}

function deriveCommitmentInstallmentView(
  installment: CommitmentInstallment,
  todayIso: string,
): DerivedCommitmentInstallmentView {
  const derivedInst = calculateInstallmentDerived(installment, todayIso);
  const settlementById = new Map<string, CommitmentSettlement>();
  for (const raw of installment.settlements || []) {
    settlementById.set(raw.id, raw);
  }

  const settlements: DerivedCommitmentSettlementView[] = derivedInst.activeSettlements
    .slice()
    .sort((a, b) => String(a.settledAt).localeCompare(String(b.settledAt)))
    .map((s) => {
      const rawSettlement = settlementById.get(s.id) ?? (s as CommitmentSettlement);
      const isCash = s.settlementType === 'CASH';
      return {
        settlement: rawSettlement,
        amount: roundMoney(Number(s.amount)),
        settledAt: String(s.settledAt),
        cashAccountId: isCash ? (rawSettlement.cashAccountId ?? null) : null,
        cashAccountName: isCash ? (rawSettlement.cashAccountName ?? null) : null,
      };
    });

  return {
    installment,
    amount: derivedInst.amount,
    settledAmount: derivedInst.settledAmount,
    pendingAmount: derivedInst.pendingAmount,
    status: derivedInst.status,
    settlements,
  };
}

export function deriveCommitmentView(
  commitment: Commitment,
  todayIso: string,
): DerivedCommitmentView {
  const sortedInstallments = [...(commitment.installments || [])].sort(
    (a, b) => a.installmentNumber - b.installmentNumber,
  );

  const installments = sortedInstallments.map((inst) =>
    deriveCommitmentInstallmentView(inst, todayIso),
  );

  const derivedCom = calculateCommitmentDerived(
    commitment.totalAmount,
    installments.map((i) => ({
      dueDate: i.installment.dueDate ? String(i.installment.dueDate) : null,
      settledAmount: i.settledAmount,
      pendingAmount: i.pendingAmount,
      status: i.status,
    })),
  );

  return {
    originBadgeText: buildOriginBadgeText(
      commitment.originType,
      commitment.categoryAccountName || null,
      commitment.cashAccountName || null,
    ),
    totalAmount: derivedCom.totalAmount,
    settledAmount: derivedCom.settledAmount,
    pendingAmount: derivedCom.pendingAmount,
    status: derivedCom.status,
    hasNoDateInstallments: derivedCom.hasNoDateInstallments,
    nextDueDate: derivedCom.nextDueDate,
    installments,
  };
}

interface CommitmentsKpiAccumulator {
  receivableTotal: number;
  payableTotal: number;
  receivableInstallmentsCount: number;
  overdueReceivableCount: number;
  overduePayableCount: number;
  noDateCount: number;
  payableInstallmentsCount: number;
  payableDueDates: string[];
}

function accumulateInstallmentKpi(
  acc: CommitmentsKpiAccumulator,
  direction: CommitmentFlowDirection,
  inst: { pendingAmount: number; dueDate: string | null; status: CommitmentStatus },
): void {
  if (inst.pendingAmount <= 0) {
    return;
  }

  if (inst.dueDate === null) {
    acc.noDateCount += 1;
  }

  const isOverdue = inst.status === 'OVERDUE';
  if (direction === 'INFLOW') {
    acc.receivableInstallmentsCount += 1;
    if (isOverdue) {
      acc.overdueReceivableCount += 1;
    }
    return;
  }

  acc.payableInstallmentsCount += 1;
  if (isOverdue) {
    acc.overduePayableCount += 1;
  }
  if (inst.dueDate) {
    acc.payableDueDates.push(inst.dueDate);
  }
}

export function computeCommitmentsKpis(commitments: CommitmentDto[]): CommitmentKpiSummary {
  const acc: CommitmentsKpiAccumulator = {
    receivableTotal: 0,
    payableTotal: 0,
    receivableInstallmentsCount: 0,
    overdueReceivableCount: 0,
    overduePayableCount: 0,
    noDateCount: 0,
    payableInstallmentsCount: 0,
    payableDueDates: [],
  };

  for (const c of commitments) {
    if (c.direction === 'INFLOW') {
      acc.receivableTotal += c.pendingAmount;
    } else {
      acc.payableTotal += c.pendingAmount;
    }

    for (const inst of c.installments) {
      accumulateInstallmentKpi(acc, c.direction, inst);
    }
  }

  acc.payableDueDates.sort((a, b) => a.localeCompare(b));

  const rec = roundMoney(acc.receivableTotal);
  const pay = roundMoney(acc.payableTotal);

  return {
    receivableTotal: rec,
    payableTotal: pay,
    netBalance: roundMoney(rec - pay),
    receivableInstallmentsCount: acc.receivableInstallmentsCount,
    overdueReceivableCount: acc.overdueReceivableCount,
    overduePayableCount: acc.overduePayableCount,
    noDateCount: acc.noDateCount,
    payableInstallmentsCount: acc.payableInstallmentsCount,
    nextPayableDueDate: acc.payableDueDates.length > 0 ? acc.payableDueDates[0] : null,
  };
}
