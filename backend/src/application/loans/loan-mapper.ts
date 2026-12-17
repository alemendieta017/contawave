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
} from '../../domain/loans/loan-calculator';
import { LoanEntity } from '../../infrastructure/database/entities/loan.entity';

export interface LoanMappingMeta {
  capitalAdjustmentsCount?: number;
  rateToBase?: number;
}

export function mapLoanToDto(
  entity: LoanEntity,
  todayIso: string = getTodayIsoDate(),
  meta: LoanMappingMeta = {},
): LoanDto {
  const sortedCols = [...(entity.chargeColumns || [])].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
  );
  const sortedInstallments = [...(entity.installments || [])].sort(
    (a, b) => a.installmentNumber - b.installmentNumber,
  );

  const colHasActiveAllocations = new Map<string, boolean>();
  for (const col of sortedCols) {
    colHasActiveAllocations.set(col.id, false);
  }

  let activeAllocationsCount = 0;

  const mappedInstallments: LoanInstallmentDto[] = sortedInstallments.map((inst) => {
    const rawAllocations = inst.allocations || [];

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
        const rawAlloc = rawAllocations.find((orig) => orig.id === a.id);
        const creditEntry = rawAlloc?.transaction?.entries?.find((e) => e.entryType === 'CREDIT');
        const chargesMap: Record<string, number> = {};
        let chargesSum = 0;
        for (const [colId, val] of Object.entries(a.allocatedChargesJson || {})) {
          const rounded = roundMoney(Number(val || 0));
          chargesMap[colId] = rounded;
          chargesSum += rounded;
        }
        const extraCharges: LoanPaymentExtraChargeDto[] = Array.isArray(rawAlloc?.extraChargesJson)
          ? rawAlloc!.extraChargesJson.map((ec) => {
              const matchingEntry = rawAlloc?.transaction?.entries?.find(
                (e) => e.entryType === 'DEBIT' && e.accountId === ec.expenseAccountId,
              );
              const knownCol = sortedCols.find((c) => c.expenseAccountId === ec.expenseAccountId);
              return {
                label: ec.label,
                expenseAccountId: ec.expenseAccountId,
                expenseAccountName:
                  matchingEntry?.account?.name ?? knownCol?.expenseAccount?.name ?? null,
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
          paymentAccountId: creditEntry?.accountId ?? null,
          paymentAccountName: creditEntry?.account?.name ?? null,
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
    expenseAccountName: col.expenseAccount?.name || 'Categoría de gasto',
    isActive: col.isActive !== false,
    sortOrder: col.sortOrder,
    hasAllocations: Boolean(colHasActiveAllocations.get(col.id)),
  }));

  const derivedLoan = calculateLoanDerived(mappedInstallments);

  const initialTransaction = entity.initialTransaction
    ? {
        id: entity.initialTransaction.id,
        accountingDate: String(entity.initialTransaction.accountingDate),
        description: entity.initialTransaction.description,
        entries: (entity.initialTransaction.entries || []).map((e) => ({
          accountId: e.accountId,
          accountName: e.account?.name || 'Cuenta',
          entryType: e.entryType,
          amount: roundMoney(Number(e.amountBase || e.amount)),
        })),
      }
    : null;

  const capitalAdjustmentsCount = meta.capitalAdjustmentsCount ?? 0;
  const activeMovementsCount = activeAllocationsCount;
  const deleteActionPreview: 'DELETE' | 'BLOCKED' = activeMovementsCount > 0 ? 'BLOCKED' : 'DELETE';

  return {
    id: entity.id,
    name: entity.name,
    currencyId: entity.currencyId,
    currencyCode: entity.currency?.code || 'PYG',
    currencySymbol: entity.currency?.symbol || '₲',
    decimalPlaces: entity.currency?.decimalPlaces ?? 0,
    rateToBase: meta.rateToBase ?? Number(entity.currency?.rateToBase ?? 1),
    initialPrincipal: roundMoney(Number(entity.initialPrincipal || 0)),
    annualRate: Number(entity.annualRate || 0),
    openingDate: String(entity.openingDate),
    startInstallmentNumber: entity.startInstallmentNumber,
    totalInstallmentsCount: entity.totalInstallmentsCount,
    liabilityAccountId: entity.liabilityAccountId,
    liabilityAccountName: entity.liabilityAccount?.name || entity.name,
    defaultPaymentAccountId: entity.defaultPaymentAccountId ?? null,
    defaultPaymentAccountName: entity.defaultPaymentAccount?.name ?? null,
    initialTransactionId: entity.initialTransactionId,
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
      entity.createdAt instanceof Date
        ? entity.createdAt.toISOString()
        : String(entity.createdAt || ''),
  };
}
