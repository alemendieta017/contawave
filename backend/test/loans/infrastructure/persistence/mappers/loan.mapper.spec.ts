import { AccountEntity } from '@/accounts/infrastructure/persistence/entities/account.entity';
import { CurrencyEntity } from '@/currencies/infrastructure/persistence/entities/currency.entity';
import { JournalEntryEntity } from '@/ledger/infrastructure/persistence/entities/journal-entry.entity';
import { TransactionEntity } from '@/ledger/infrastructure/persistence/entities/transaction.entity';
import { LoanChargeColumnEntity } from '@/loans/infrastructure/persistence/entities/loan-charge-column.entity';
import { LoanInstallmentEntity } from '@/loans/infrastructure/persistence/entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from '@/loans/infrastructure/persistence/entities/loan-payment-allocation.entity';
import { LoanEntity } from '@/loans/infrastructure/persistence/entities/loan.entity';
import { LoanMapper } from '@/loans/infrastructure/persistence/mappers/loan.mapper';

describe('LoanMapper (Persistence -> Domain)', () => {
  it('maps LoanChargeColumnEntity with expense account name and defaults', () => {
    const colEntity = Object.assign(new LoanChargeColumnEntity(), {
      id: 'col-1',
      loanId: 'loan-1',
      name: 'Interés',
      expenseAccountId: 'exp-1',
      expenseAccount: Object.assign(new AccountEntity(), { name: 'Intereses Financieros' }),
      isActive: true,
      sortOrder: '2' as unknown as number,
      createdAt: new Date('2026-09-01T00:00:00.000Z'),
    });

    const mapped = LoanMapper.toDomainChargeColumn(colEntity);
    expect(mapped).toEqual({
      id: 'col-1',
      loanId: 'loan-1',
      name: 'Interés',
      expenseAccountId: 'exp-1',
      expenseAccountName: 'Intereses Financieros',
      isActive: true,
      sortOrder: 2,
      chargeKind: 'fixed',
      ruleValue: 0,
      includedInPayment: false,
      createdAt: colEntity.createdAt,
    });
  });

  it('maps LoanPaymentAllocationEntity resolving payment account and extra charge expense name', () => {
    const chargeColumns = [
      {
        id: 'col-1',
        loanId: 'loan-1',
        name: 'Seguro',
        expenseAccountId: 'exp-seg',
        expenseAccountName: 'Seguros Préstamo',
        isActive: true,
        sortOrder: 0,
      },
    ];

    const allocEntity = Object.assign(new LoanPaymentAllocationEntity(), {
      id: 'alloc-1',
      installmentId: 'inst-1',
      transactionId: 'tx-pay-1',
      principalJournalEntryId: 'je-p',
      allocatedPrincipal: '500000.0000' as unknown as number,
      allocatedChargesJson: { 'col-1': 15000 },
      extraChargesJson: [
        { label: 'Mora', expenseAccountId: 'exp-mora', amount: 2500 },
        { label: 'Seguro extra', expenseAccountId: 'exp-seg', amount: 5000 },
      ],
      principalAdjustmentsJson: [{ installmentId: 'inst-2', deltaPrincipal: -10000 }],
      paidAt: '2026-10-05',
      createdAt: new Date('2026-10-05T10:00:00.000Z'),
      transaction: Object.assign(new TransactionEntity(), {
        entries: [
          Object.assign(new JournalEntryEntity(), {
            accountId: 'bank-1',
            entryType: 'CREDIT',
            account: Object.assign(new AccountEntity(), { name: 'Banco Itaú' }),
          }),
          Object.assign(new JournalEntryEntity(), {
            accountId: 'exp-mora',
            entryType: 'DEBIT',
            account: Object.assign(new AccountEntity(), { name: 'Cargos por Mora' }),
          }),
        ],
      }),
    });

    const mapped = LoanMapper.toDomainAllocation(allocEntity, chargeColumns);

    expect(mapped.allocatedPrincipal).toBe(500000);
    expect(mapped.paymentAccountId).toBe('bank-1');
    expect(mapped.paymentAccountName).toBe('Banco Itaú');
    expect(mapped.extraChargesJson).toEqual([
      {
        label: 'Mora',
        expenseAccountId: 'exp-mora',
        expenseAccountName: 'Cargos por Mora',
        amount: 2500,
      },
      {
        label: 'Seguro extra',
        expenseAccountId: 'exp-seg',
        expenseAccountName: 'Seguros Préstamo',
        amount: 5000,
      },
    ]);
    expect(mapped.principalAdjustmentsJson).toEqual([
      { installmentId: 'inst-2', deltaPrincipal: -10000 },
    ]);
  });

  it('maps full LoanEntity, LoanInstallmentWithParent, and LoanAllocationWithParent', () => {
    const loanEntity = Object.assign(new LoanEntity(), {
      id: 'loan-1',
      userId: 'user-1',
      name: 'Préstamo Auto',
      currencyId: 'usd',
      currency: Object.assign(new CurrencyEntity(), {
        id: 'usd',
        code: 'USD',
        symbol: '$',
        decimalPlaces: 2,
        rateToBase: '7500.0000' as unknown as number,
      }),
      initialPrincipal: '10000.0000' as unknown as number,
      annualRate: '12.5000' as unknown as number,
      openingDate: '2026-09-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 12,
      liabilityAccountId: 'liab-1',
      liabilityAccount: Object.assign(new AccountEntity(), { name: 'Préstamo Auto' }),
      defaultPaymentAccountId: 'bank-1',
      defaultPaymentAccount: Object.assign(new AccountEntity(), { name: 'Banco USD' }),
      initialTransactionId: 'tx-init',
      initialTransaction: Object.assign(new TransactionEntity(), {
        id: 'tx-init',
        accountingDate: '2026-09-01',
        description: 'Desembolso',
        entries: [
          Object.assign(new JournalEntryEntity(), {
            accountId: 'bank-1',
            entryType: 'DEBIT',
            amount: 10000,
            amountBase: 75000000,
            account: Object.assign(new AccountEntity(), { name: 'Banco USD' }),
          }),
        ],
      }),
      status: 'ACTIVE',
      chargeColumns: [
        Object.assign(new LoanChargeColumnEntity(), {
          id: 'col-1',
          loanId: 'loan-1',
          name: 'Interés',
          expenseAccountId: 'exp-int',
          isActive: true,
          sortOrder: 0,
        }),
      ],
      installments: [
        Object.assign(new LoanInstallmentEntity(), {
          id: 'inst-1',
          loanId: 'loan-1',
          installmentNumber: 1,
          dueDate: '2026-10-01',
          principalAmount: '1000.0000' as unknown as number,
          chargesJson: { 'col-1': 50 },
          allocations: [],
        }),
      ],
      createdAt: new Date('2026-09-01T00:00:00.000Z'),
      updatedAt: new Date('2026-09-01T00:00:00.000Z'),
    });

    const domainLoan = LoanMapper.toDomain(loanEntity);
    expect(domainLoan.currency?.rateToBase).toBe(7500);
    expect(domainLoan.initialPrincipal).toBe(10000);
    expect(domainLoan.annualRate).toBe(12.5);
    expect(domainLoan.liabilityAccountName).toBe('Préstamo Auto');
    expect(domainLoan.defaultPaymentAccountName).toBe('Banco USD');
    expect(domainLoan.initialTransaction?.entries[0].amount).toBe(75000000);
    expect(domainLoan.installments).toHaveLength(1);

    const instEntity = Object.assign(new LoanInstallmentEntity(), {
      ...loanEntity.installments[0],
      loan: loanEntity,
    });
    const instWithParent = LoanMapper.toDomainInstallmentWithParent(instEntity);
    expect(instWithParent.loan.id).toBe('loan-1');
    expect(instWithParent.principalAmount).toBe(1000);

    const allocEntity = Object.assign(new LoanPaymentAllocationEntity(), {
      id: 'alloc-1',
      installmentId: 'inst-1',
      transactionId: 'tx-pay',
      principalJournalEntryId: null,
      allocatedPrincipal: 500,
      allocatedChargesJson: {},
      extraChargesJson: [],
      principalAdjustmentsJson: [],
      paidAt: '2026-10-01',
      installment: instEntity,
    });
    const allocWithParent = LoanMapper.toDomainAllocationWithParent(allocEntity);
    expect(allocWithParent.installment.id).toBe('inst-1');
    expect(allocWithParent.installment.loan.id).toBe('loan-1');
  });
});
