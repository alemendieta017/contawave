import {
  LoanChargeColumnDto,
  LoanDto,
  LoanInstallmentDto,
  LoanPaymentAllocationDto,
  LoanPaymentExtraChargeDto,
} from '@sistema-contable/shared';
import {
  calculateLoanDerived,
  calculateLoanInstallmentDerived,
  getTodayIsoDate,
  roundMoney,
} from '../domain/loan-calculator';
import { Loan, LoanPaymentAllocation } from '../domain/loan.model';

export interface LoanMappingMeta {
  capitalAdjustmentsCount?: number;
  rateToBase?: number;
}

export function mapLoanToDto(
  loan: Loan,
  todayIso: string = getTodayIsoDate(),
  meta: LoanMappingMeta = {},
): LoanDto {
  const sortedCols = [...(loan.chargeColumns || [])].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
  const sortedInstallments = [...(loan.installments || [])].sort(
    (a, b) => a.installmentNumber - b.installmentNumber,
  );

  const colHasActiveAllocations = new Map<string, boolean>();
  for (const col of sortedCols) {
    colHasActiveAllocations.set(col.id, false);
  }

  let activeAllocationsCount = 0;

  const mappedInstallments: LoanInstallmentDto[] = sortedInstallments.map((inst) => {
    const rawAllocations = inst.allocations || [];
    const allocById = new Map<string, LoanPaymentAllocation>();
    for (const rawAlloc of rawAllocations) {
      allocById.set(rawAlloc.id, rawAlloc);
    }

    const derivedInst = calculateLoanInstallmentDerived(inst, sortedCols, todayIso);
    activeAllocationsCount += derivedInst.activeAllocations.length;

    for (const activeAlloc of derivedInst.activeAllocations) {
      for (const [colId, amt] of Object.entries(activeAlloc.allocatedChargesJson || {})) {
        if (Number(amt || 0) > 0) {
          colHasActiveAllocations.set(colId, true);
        }
      }
    }

    const mappedAllocations: LoanPaymentAllocationDto[] = derivedInst.activeAllocations
      .slice()
      .sort((a, b) => String(a.paidAt).localeCompare(String(b.paidAt)))
      .map((a) => {
        const domainAlloc = allocById.get(a.id);
        const chargesMap: Record<string, number> = {};
        let chargesSum = 0;
        for (const [colId, val] of Object.entries(a.allocatedChargesJson || {})) {
          const rounded = roundMoney(Number(val || 0));
          chargesMap[colId] = rounded;
          chargesSum += rounded;
        }
        const extraCharges: LoanPaymentExtraChargeDto[] = Array.isArray(
          domainAlloc?.extraChargesJson,
        )
          ? domainAlloc!.extraChargesJson.map((ec) => {
              const knownCol = sortedCols.find((c) => c.expenseAccountId === ec.expenseAccountId);
              return {
                label: ec.label,
                expenseAccountId: ec.expenseAccountId,
                expenseAccountName: ec.expenseAccountName ?? knownCol?.expenseAccountName ?? null,
                amount: roundMoney(Number(ec.amount || 0)),
              };
            })
          : [];
        const extraSum = extraCharges.reduce((sum, ec) => sum + ec.amount, 0);
        const principal = roundMoney(Number(a.allocatedPrincipal || 0));
        return {
          id: a.id,
          installmentId: a.installmentId,
          transactionId: a.transactionId,
          principalJournalEntryId: a.principalJournalEntryId ?? null,
          allocatedPrincipal: principal,
          allocatedCharges: chargesMap,
          extraCharges,
          totalAmount: roundMoney(principal + chargesSum + extraSum),
          paidAt: String(a.paidAt),
          paymentAccountId: domainAlloc?.paymentAccountId ?? null,
          paymentAccountName: domainAlloc?.paymentAccountName ?? null,
          createdAt:
            a.createdAt instanceof Date
              ? a.createdAt.toISOString()
              : String(a.createdAt || a.paidAt),
        };
      });

    return {
      id: inst.id,
      loanId: inst.loanId,
      installmentNumber: inst.installmentNumber,
      dueDate: String(inst.dueDate),
      principalAmount: derivedInst.principalAmount,
      charges: derivedInst.charges,
      paidPrincipal: derivedInst.paidPrincipal,
      pendingPrincipal: derivedInst.pendingPrincipal,
      paidCharges: derivedInst.paidCharges,
      pendingCharges: derivedInst.pendingCharges,
      scheduledTotal: derivedInst.scheduledTotal,
      paidTotal: derivedInst.paidTotal,
      pendingTotal: derivedInst.pendingTotal,
      status: derivedInst.status,
      isOverdue: derivedInst.isOverdue,
      allocations: mappedAllocations,
    };
  });

  const mappedColumns: LoanChargeColumnDto[] = sortedCols.map((col) => ({
    id: col.id,
    name: col.name,
    expenseAccountId: col.expenseAccountId,
    expenseAccountName: col.expenseAccountName || 'Categoría de gasto',
    isActive: col.isActive !== false,
    sortOrder: col.sortOrder,
    hasAllocations: Boolean(colHasActiveAllocations.get(col.id)),
  }));

  const derivedLoan = calculateLoanDerived(mappedInstallments);

  const initialTransaction = loan.initialTransaction
    ? {
        id: loan.initialTransaction.id,
        accountingDate: String(loan.initialTransaction.accountingDate),
        description: loan.initialTransaction.description,
        entries: (loan.initialTransaction.entries || []).map((e) => ({
          accountId: e.accountId,
          accountName: e.accountName || 'Cuenta',
          entryType: e.entryType,
          amount: roundMoney(Number(e.amount)),
        })),
      }
    : null;

  const capitalAdjustmentsCount = meta.capitalAdjustmentsCount ?? 0;
  const activeMovementsCount = activeAllocationsCount;
  const deleteActionPreview: 'DELETE' | 'BLOCKED' = activeMovementsCount > 0 ? 'BLOCKED' : 'DELETE';

  return {
    id: loan.id,
    name: loan.name,
    currencyId: loan.currencyId,
    currencyCode: loan.currency?.code || 'PYG',
    currencySymbol: loan.currency?.symbol || '₲',
    decimalPlaces: loan.currency?.decimalPlaces ?? 0,
    rateToBase: meta.rateToBase ?? Number(loan.currency?.rateToBase ?? 1),
    initialPrincipal: roundMoney(Number(loan.initialPrincipal || 0)),
    annualRate: Number(loan.annualRate || 0),
    openingDate: String(loan.openingDate),
    startInstallmentNumber: loan.startInstallmentNumber,
    totalInstallmentsCount: loan.totalInstallmentsCount,
    liabilityAccountId: loan.liabilityAccountId,
    liabilityAccountName: loan.liabilityAccountName || loan.name,
    defaultPaymentAccountId: loan.defaultPaymentAccountId ?? null,
    defaultPaymentAccountName: loan.defaultPaymentAccountName ?? null,
    initialTransactionId: loan.initialTransactionId,
    initialTransaction,
    status: derivedLoan.status,
    paidPrincipal: derivedLoan.paidPrincipal,
    pendingPrincipal: derivedLoan.pendingPrincipal,
    paidChargesTotal: derivedLoan.paidChargesTotal,
    totalPaid: derivedLoan.totalPaid,
    progressPercent: derivedLoan.progressPercent,
    paidInstallmentsCount: derivedLoan.paidInstallmentsCount,
    pendingInstallmentsCount: derivedLoan.pendingInstallmentsCount,
    nextDueDate: derivedLoan.nextDueDate,
    nextInstallmentNumber: derivedLoan.nextInstallmentNumber,
    nextInstallmentPendingTotal: derivedLoan.nextInstallmentPendingTotal,
    isNextOverdue: derivedLoan.isNextOverdue,
    activeMovementsCount,
    capitalAdjustmentsCount,
    deleteActionPreview,
    chargeColumns: mappedColumns,
    installments: mappedInstallments,
    createdAt:
      loan.createdAt instanceof Date ? loan.createdAt.toISOString() : String(loan.createdAt || ''),
  };
}
