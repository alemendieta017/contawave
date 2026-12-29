import { mapLoanToDto } from '@/loans/application/mappers/loan.mapper';
import { Loan } from '@/loans/domain/models/loan.model';

describe('mapLoanToDto', () => {
  it('sorts chargeColumns and installments, resolves extra charge expense names, and computes BLOCKED delete preview', () => {
    const loan: Loan = {
      id: 'loan-1',
      userId: 'user-1',
      name: 'Préstamo Hipotecario',
      currencyId: 'usd',
      currency: {
        id: 'usd',
        code: 'USD',
        symbol: '$',
        decimalPlaces: 2,
        rateToBase: 7500,
      },
      initialPrincipal: 2000,
      annualRate: 8.5,
      openingDate: '2026-09-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 2,
      liabilityAccountId: 'liab-1',
      liabilityAccountName: 'Hipoteca USD',
      defaultPaymentAccountId: 'bank-1',
      defaultPaymentAccountName: 'Banco USD',
      initialTransactionId: 'tx-init',
      initialTransaction: {
        id: 'tx-init',
        accountingDate: '2026-09-01',
        description: 'Alta préstamo',
        entries: [
          { accountId: 'bank-1', accountName: 'Banco USD', entryType: 'DEBIT', amount: 2000 },
          { accountId: 'liab-1', accountName: '', entryType: 'CREDIT', amount: 2000 },
        ],
      },
      status: 'ACTIVE',
      chargeColumns: [
        {
          id: 'col-seg',
          loanId: 'loan-1',
          name: 'Seguro',
          expenseAccountId: 'exp-seg',
          expenseAccountName: 'Seguros',
          isActive: false,
          sortOrder: 2,
        },
        {
          id: 'col-int',
          loanId: 'loan-1',
          name: 'Interés',
          expenseAccountId: 'exp-int',
          expenseAccountName: 'Intereses',
          isActive: true,
          sortOrder: 1,
        },
        {
          id: 'col-adm',
          loanId: 'loan-1',
          name: 'Administración',
          expenseAccountId: 'exp-adm',
          expenseAccountName: null,
          isActive: true,
          sortOrder: 1, // tie-break by name: Administración < Interés
        },
      ],
      installments: [
        {
          id: 'inst-2',
          loanId: 'loan-1',
          installmentNumber: 2,
          dueDate: '2026-11-01',
          principalAmount: 1000,
          chargesJson: { 'col-int': 40, 'col-adm': 10 },
          allocations: [],
        },
        {
          id: 'inst-1',
          loanId: 'loan-1',
          installmentNumber: 1,
          dueDate: '2026-10-01',
          principalAmount: 1000,
          chargesJson: { 'col-int': 50, 'col-adm': 10 },
          allocations: [
            {
              id: 'alloc-2',
              installmentId: 'inst-1',
              transactionId: 'tx-a2',
              principalJournalEntryId: 'je-2',
              allocatedPrincipal: 600,
              allocatedChargesJson: { 'col-int': 50 },
              extraChargesJson: [
                {
                  label: 'Interés punitorio',
                  expenseAccountId: 'exp-int', // falls back to col-int expenseAccountName
                  expenseAccountName: null,
                  amount: 15.5,
                },
              ],
              principalAdjustmentsJson: [],
              paidAt: '2026-10-03',
              paymentAccountId: 'bank-1',
              paymentAccountName: 'Banco USD',
              createdAt: new Date('2026-10-03T12:00:00.000Z'),
            },
            {
              id: 'alloc-1',
              installmentId: 'inst-1',
              transactionId: 'tx-a1',
              principalJournalEntryId: 'je-1',
              allocatedPrincipal: 400,
              allocatedChargesJson: { 'col-adm': 10 },
              extraChargesJson: [],
              principalAdjustmentsJson: [],
              paidAt: '2026-10-01',
              paymentAccountId: 'bank-1',
              paymentAccountName: 'Banco USD',
              createdAt: '2026-10-01T10:00:00.000Z',
            },
          ],
        },
      ],
      createdAt: new Date('2026-09-01T08:00:00.000Z'),
    };

    const dto = mapLoanToDto(loan, '2026-10-15', {
      capitalAdjustmentsCount: 2,
      rateToBase: 7600,
    });

    expect(dto.currencyCode).toBe('USD');
    expect(dto.rateToBase).toBe(7600);
    expect(dto.capitalAdjustmentsCount).toBe(2);
    expect(dto.activeMovementsCount).toBe(2);
    expect(dto.deleteActionPreview).toBe('BLOCKED');
    expect(dto.createdAt).toBe('2026-09-01T08:00:00.000Z');
    expect(dto.initialTransaction?.entries[1].accountName).toBe('Cuenta');

    // Columns sorted by sortOrder then name
    expect(dto.chargeColumns.map((c) => c.id)).toEqual(['col-adm', 'col-int', 'col-seg']);
    expect(dto.chargeColumns[0]).toEqual(
      expect.objectContaining({
        expenseAccountName: 'Categoría de gasto',
        hasAllocations: true,
      }),
    );
    expect(dto.chargeColumns[1].hasAllocations).toBe(true);
    expect(dto.chargeColumns[2]).toEqual(
      expect.objectContaining({
        isActive: false,
        hasAllocations: false,
      }),
    );

    // Installments sorted by installmentNumber
    expect(dto.installments.map((i) => i.installmentNumber)).toEqual([1, 2]);
    expect(dto.installments[0].status).toBe('PAID');
    expect(dto.installments[0].allocations.map((a) => a.id)).toEqual(['alloc-1', 'alloc-2']);
    expect(dto.installments[0].allocations[1].totalAmount).toBe(665.5);
    expect(dto.installments[0].allocations[1].extraCharges[0].expenseAccountName).toBe('Intereses');
    expect(dto.installments[1].status).toBe('PENDING');
  });

  it('defaults optional currency/account fields and sets deleteActionPreview to DELETE when no active allocations exist', () => {
    const loan: Loan = {
      id: 'loan-2',
      userId: 'user-1',
      name: 'Préstamo Simple',
      currencyId: 'pyg',
      initialPrincipal: 1000000,
      annualRate: 0,
      openingDate: '2026-10-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 1,
      liabilityAccountId: 'liab-2',
      defaultPaymentAccountId: null,
      initialTransactionId: 'tx-2',
      status: 'ACTIVE',
      chargeColumns: [],
      installments: [
        {
          id: 'inst-1',
          loanId: 'loan-2',
          installmentNumber: 1,
          dueDate: '2026-11-01',
          principalAmount: 1000000,
          chargesJson: {},
          allocations: [],
        },
      ],
      createdAt: '2026-10-01T00:00:00.000Z',
    };

    const dto = mapLoanToDto(loan, '2026-10-15');

    expect(dto.currencyCode).toBe('PYG');
    expect(dto.currencySymbol).toBe('₲');
    expect(dto.decimalPlaces).toBe(0);
    expect(dto.rateToBase).toBe(1);
    expect(dto.liabilityAccountName).toBe('Préstamo Simple');
    expect(dto.initialTransaction).toBeNull();
    expect(dto.activeMovementsCount).toBe(0);
    expect(dto.deleteActionPreview).toBe('DELETE');
  });
});
