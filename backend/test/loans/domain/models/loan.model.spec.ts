import {
  calculateLoanDerived,
  calculateLoanInstallmentDerived,
} from '@/loans/domain/calculators/loan-calculator';
import {
  Loan,
  LoanAllocationWithParent,
  LoanChargeColumn,
  LoanInstallment,
  LoanInstallmentWithParent,
  LoanPaymentAllocation,
  LoanTransactionRef,
} from '@/loans/domain/models/loan.model';

describe('Loan Domain Model Contracts', () => {
  it('models a complete Loan aggregate with charge columns, installments, and allocations', () => {
    const col: LoanChargeColumn = {
      id: 'col-int',
      loanId: 'loan-1',
      name: 'Interés',
      expenseAccountId: 'exp-int',
      expenseAccountName: 'Intereses',
      isActive: true,
      sortOrder: 0,
    };

    const alloc: LoanPaymentAllocation = {
      id: 'alloc-1',
      installmentId: 'inst-1',
      transactionId: 'tx-pay-1',
      principalJournalEntryId: 'je-1',
      allocatedPrincipal: 500000,
      allocatedChargesJson: { 'col-int': 50000 },
      extraChargesJson: [{ label: 'Mora', expenseAccountId: 'exp-mora', amount: 10000 }],
      principalAdjustmentsJson: [{ installmentId: 'inst-2', deltaPrincipal: -50000 }],
      paidAt: '2026-10-05',
      paymentAccountId: 'bank-1',
      paymentAccountName: 'Banco Itaú',
    };

    const inst: LoanInstallment = {
      id: 'inst-1',
      loanId: 'loan-1',
      installmentNumber: 1,
      dueDate: '2026-10-05',
      principalAmount: 500000,
      chargesJson: { 'col-int': 50000 },
      allocations: [alloc],
    };

    const loan: Loan = {
      id: 'loan-1',
      userId: 'user-1',
      name: 'Préstamo Personal',
      currencyId: 'pyg',
      currency: { id: 'pyg', code: 'PYG', symbol: '₲', decimalPlaces: 0, rateToBase: 1 },
      initialPrincipal: 1000000,
      annualRate: 12,
      openingDate: '2026-09-05',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 2,
      liabilityAccountId: 'liab-1',
      liabilityAccountName: 'Préstamo Personal',
      defaultPaymentAccountId: 'bank-1',
      defaultPaymentAccountName: 'Banco Itaú',
      initialTransactionId: 'tx-init',
      initialTransaction: {
        id: 'tx-init',
        accountingDate: '2026-09-05',
        description: 'Desembolso',
        entries: [
          { accountId: 'bank-1', accountName: 'Banco Itaú', entryType: 'DEBIT', amount: 1000000 },
          {
            accountId: 'liab-1',
            accountName: 'Préstamo Personal',
            entryType: 'CREDIT',
            amount: 1000000,
          },
        ],
      },
      status: 'ACTIVE',
      chargeColumns: [col],
      installments: [
        inst,
        {
          id: 'inst-2',
          loanId: 'loan-1',
          installmentNumber: 2,
          dueDate: '2026-11-05',
          principalAmount: 500000,
          chargesJson: { 'col-int': 25000 },
          allocations: [],
        },
      ],
      createdAt: new Date('2026-09-05T10:00:00.000Z'),
    };

    const instWithParent: LoanInstallmentWithParent = { ...inst, loan };
    const allocWithParent: LoanAllocationWithParent = { ...alloc, installment: instWithParent };
    const txRef: LoanTransactionRef = { id: 'tx-adj', originEntityId: loan.id };

    expect(instWithParent.loan.id).toBe('loan-1');
    expect(allocWithParent.installment.loan.name).toBe('Préstamo Personal');
    expect(txRef.originEntityId).toBe('loan-1');

    const derivedInst = calculateLoanInstallmentDerived(inst, loan.chargeColumns, '2026-10-10');
    expect(derivedInst.status).toBe('PAID');
    expect(derivedInst.paidTotal).toBe(560000);

    const derivedLoan = calculateLoanDerived([
      { ...derivedInst, installmentNumber: 1, dueDate: inst.dueDate },
      {
        ...calculateLoanInstallmentDerived(loan.installments[1], loan.chargeColumns, '2026-10-10'),
        installmentNumber: 2,
        dueDate: '2026-11-05',
      },
    ]);
    expect(derivedLoan.status).toBe('ACTIVE');
    expect(derivedLoan.paidPrincipal).toBe(500000);
    expect(derivedLoan.pendingPrincipal).toBe(500000);
  });
});
