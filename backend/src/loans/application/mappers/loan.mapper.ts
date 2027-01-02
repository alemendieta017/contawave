import {
  LoanChargeColumnDto,
  LoanDto,
  LoanInstallmentDto,
  LoanPaymentAllocationDto,
  LoanPaymentExtraChargeDto,
} from '@sistema-contable/shared';
import { deriveLoanView, roundMoney } from '../../domain/calculators/loan-calculator';
import { Loan } from '../../domain/models/loan.model';

export interface LoanMappingMeta {
  capitalAdjustmentsCount?: number;
  rateToBase?: number;
}

export function mapLoanToDto(loan: Loan, todayIso: string, meta: LoanMappingMeta = {}): LoanDto {
  const view = deriveLoanView(loan, todayIso);

  const mappedInstallments: LoanInstallmentDto[] = view.installments.map((instView) => {
    const inst = instView.installment;
    const derivedInst = instView.derived;
    const mappedAllocations: LoanPaymentAllocationDto[] = instView.allocations.map((allocView) => {
      const a = allocView.allocation;
      const extraCharges: LoanPaymentExtraChargeDto[] = allocView.extraCharges.map((ec) => ({
        label: ec.label,
        expenseAccountId: ec.expenseAccountId,
        expenseAccountName: ec.expenseAccountName ?? null,
        amount: ec.amount,
      }));
      return {
        id: a.id,
        installmentId: a.installmentId,
        transactionId: a.transactionId,
        principalJournalEntryId: a.principalJournalEntryId ?? null,
        allocatedPrincipal: allocView.allocatedPrincipal,
        allocatedCharges: allocView.allocatedCharges,
        extraCharges,
        totalAmount: allocView.totalAmount,
        paidAt: allocView.paidAt,
        paymentAccountId: a.paymentAccountId ?? null,
        paymentAccountName: a.paymentAccountName ?? null,
        createdAt:
          a.createdAt instanceof Date
            ? a.createdAt.toISOString()
            : String(a.createdAt || allocView.paidAt),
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
      manualOverrides: Array.isArray(inst.manualOverridesJson) ? inst.manualOverridesJson : [],
      allocations: mappedAllocations,
    };
  });

  const mappedColumns: LoanChargeColumnDto[] = view.chargeColumns.map(
    ({ column, hasAllocations }) => ({
      id: column.id,
      name: column.name,
      expenseAccountId: column.expenseAccountId,
      expenseAccountName: column.expenseAccountName || 'Categoría de gasto',
      isActive: column.isActive !== false,
      sortOrder: column.sortOrder,
      hasAllocations,
      chargeKind: column.chargeKind ?? 'fixed',
      ruleValue: Number(column.ruleValue ?? 0),
      includedInPayment: Boolean(column.includedInPayment),
    }),
  );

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
    isEstimated: Boolean(loan.isEstimated),
    calculatorMeta: loan.calculatorMetaJson ?? null,
    openingDate: String(loan.openingDate),
    startInstallmentNumber: loan.startInstallmentNumber,
    totalInstallmentsCount: loan.totalInstallmentsCount,
    liabilityAccountId: loan.liabilityAccountId,
    liabilityAccountName: loan.liabilityAccountName || loan.name,
    defaultPaymentAccountId: loan.defaultPaymentAccountId ?? null,
    defaultPaymentAccountName: loan.defaultPaymentAccountName ?? null,
    initialTransactionId: loan.initialTransactionId,
    initialTransaction,
    status: view.status,
    paidPrincipal: view.paidPrincipal,
    pendingPrincipal: view.pendingPrincipal,
    paidChargesTotal: view.paidChargesTotal,
    totalPaid: view.totalPaid,
    progressPercent: view.progressPercent,
    paidInstallmentsCount: view.paidInstallmentsCount,
    pendingInstallmentsCount: view.pendingInstallmentsCount,
    nextDueDate: view.nextDueDate,
    nextInstallmentNumber: view.nextInstallmentNumber,
    nextInstallmentPendingTotal: view.nextInstallmentPendingTotal,
    isNextOverdue: view.isNextOverdue,
    activeMovementsCount: view.activeMovementsCount,
    capitalAdjustmentsCount: meta.capitalAdjustmentsCount ?? 0,
    deleteActionPreview: view.deleteActionPreview,
    chargeColumns: mappedColumns,
    installments: mappedInstallments,
    createdAt:
      loan.createdAt instanceof Date ? loan.createdAt.toISOString() : String(loan.createdAt || ''),
  };
}
