import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { Account as LedgerAccount } from '@/ledger/domain/models/ledger.model';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { GetLoansUseCase } from '@/loans/application/use-cases/get-loans.use-case';
import { UpdateLoanPlanUseCase } from '@/loans/application/use-cases/update-loan-plan.use-case';
import { Loan, LoanChargeColumn, LoanInstallment } from '@/loans/domain/models/loan.model';
import { LoanRepository } from '@/loans/domain/repositories/loan.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CUR_PYG_ID = '22222222-2222-4222-8222-222222222222';
const ACC_BANK_ID = '44444444-4444-4444-8444-444444444444';
const ACC_CAPITAL_ID = '55555555-5555-4555-8555-555555555555';
const ACC_INTEREST_ID = '66666666-6666-4666-8666-666666666666';
const ACC_INSURANCE_ID = '77777777-7777-4777-8777-777777777777';
const ACC_INCOME_ID = '88888888-8888-4888-8888-888888888888';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COL_INT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COL_SEG_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const INST_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const INST_2_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ALLOC_1_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';
const TX_PAY_ID = '34343434-3434-4343-8343-343434343434';

describe('UpdateLoanPlanUseCase', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function buildUpdateContext() {
    const bankAcc = new Account(
      ACC_BANK_ID,
      USER_ID,
      'Banco Itaú',
      'ASSET',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      true,
      null,
      null,
      false,
      null,
    );
    const interestAcc = new Account(
      ACC_INTEREST_ID,
      USER_ID,
      'Intereses',
      'EXPENSE',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      false,
      null,
      null,
      false,
      null,
    );
    const insuranceAcc = new Account(
      ACC_INSURANCE_ID,
      USER_ID,
      'Seguros',
      'EXPENSE',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      false,
      null,
      null,
      false,
      null,
    );
    const incomeAcc = new Account(
      ACC_INCOME_ID,
      USER_ID,
      'Quita de Deuda',
      'INCOME',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      false,
      null,
      null,
      false,
      null,
    );
    const liabilityAcc = new Account(
      ACC_LIABILITY_ID,
      USER_ID,
      'Préstamo Personal',
      'LIABILITY',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      false,
      null,
      null,
      true,
      'LOAN',
    );
    const capitalAcc = new LedgerAccount(
      ACC_CAPITAL_ID,
      USER_ID,
      'Capital Inicial',
      'EQUITY',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      null,
      'CAPITAL',
      false,
      false,
      null,
    );

    const colInt: LoanChargeColumn = {
      id: COL_INT_ID,
      loanId: LOAN_ID,
      name: 'Interés',
      expenseAccountId: ACC_INTEREST_ID,
      isActive: true,
      sortOrder: 0,
    };

    const colSeg: LoanChargeColumn = {
      id: COL_SEG_ID,
      loanId: LOAN_ID,
      name: 'Seguros',
      expenseAccountId: ACC_INSURANCE_ID,
      isActive: true,
      sortOrder: 1,
    };

    const inst1Paid: LoanInstallment = {
      id: INST_1_ID,
      loanId: LOAN_ID,
      installmentNumber: 1,
      dueDate: '2026-11-05',
      principalAmount: 500000,
      chargesJson: { [COL_INT_ID]: 50000, [COL_SEG_ID]: 10000 },
      allocations: [
        {
          id: ALLOC_1_ID,
          installmentId: INST_1_ID,
          transactionId: TX_PAY_ID,
          principalJournalEntryId: null,
          allocatedPrincipal: 500000,
          allocatedChargesJson: { [COL_INT_ID]: 50000 },
          extraChargesJson: [],
          principalAdjustmentsJson: [],
          paidAt: '2026-11-05',
        },
      ],
    };

    const inst2Partial: LoanInstallment = {
      id: INST_2_ID,
      loanId: LOAN_ID,
      installmentNumber: 2,
      dueDate: '2026-12-05',
      principalAmount: 500000,
      chargesJson: { [COL_INT_ID]: 40000 },
      allocations: [
        {
          id: 'alloc-2',
          installmentId: INST_2_ID,
          transactionId: 'tx-2',
          principalJournalEntryId: null,
          allocatedPrincipal: 200000,
          allocatedChargesJson: {},
          extraChargesJson: [],
          principalAdjustmentsJson: [],
          paidAt: '2026-12-01',
        },
      ],
    };

    const loan: Loan = {
      id: LOAN_ID,
      userId: USER_ID,
      name: 'Préstamo Personal',
      currencyId: CUR_PYG_ID,
      currency: { id: CUR_PYG_ID, code: 'PYG', symbol: '₲', decimalPlaces: 0, rateToBase: 1 },
      initialPrincipal: 1000000,
      annualRate: 13.5,
      openingDate: '2026-10-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 2,
      liabilityAccountId: ACC_LIABILITY_ID,
      defaultPaymentAccountId: null,
      initialTransactionId: TX_INIT_ID,
      status: 'ACTIVE',
      chargeColumns: [colInt, colSeg],
      installments: [inst1Paid, inst2Partial],
      createdAt: new Date(),
    };

    const accountRepository = {
      findById: jest.fn(async (id: string) => {
        if (id === ACC_BANK_ID) return bankAcc;
        if (id === ACC_INTEREST_ID) return interestAcc;
        if (id === ACC_INSURANCE_ID) return insuranceAcc;
        if (id === ACC_INCOME_ID) return incomeAcc;
        if (id === ACC_LIABILITY_ID) return liabilityAcc;
        return null;
      }),
      save: jest.fn(async (acc: Account) => acc),
    } as unknown as jest.Mocked<AccountRepository>;

    const loanRepository = {
      findById: jest.fn().mockResolvedValue(loan),
      saveChargeColumn: jest.fn(async (input) => ({ ...input, id: input.id || 'new-col-id' })),
      deleteChargeColumn: jest.fn().mockResolvedValue(undefined),
      saveInstallments: jest.fn(async (inputs) => inputs),
      deleteInstallments: jest.fn().mockResolvedValue(undefined),
      updateLoan: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<LoanRepository>;

    const systemAccountService = {
      getOrCreateSystemAccount: jest.fn().mockResolvedValue(capitalAcc),
      resolveUniqueAccountName: jest.fn().mockImplementation(async (_u: string, n: string) => n),
      postDoubleEntry: jest.fn().mockResolvedValue({ transaction: { id: 'tx-adj' } }),
    } as unknown as SystemAccountService;

    const getLoansUseCase = {
      getById: jest.fn().mockResolvedValue({ id: LOAN_ID }),
    } as unknown as GetLoansUseCase;

    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const userCurrencyService = {
      getRateToBase: jest.fn().mockResolvedValue(1),
    } as unknown as UserCurrencyService;

    return {
      useCase: new UpdateLoanPlanUseCase(
        txManager,
        loanRepository,
        accountRepository,
        systemAccountService,
        getLoansUseCase,
        userCurrencyService,
      ),
      loanRepository,
      accountRepository,
      systemAccountService,
    };
  }

  it('rejects missing adjustment on capital change, protects PAID/PARTIAL invariants, and handles column archive vs delete', async () => {
    const { useCase, systemAccountService } = buildUpdateContext();

    // Paid principal = 200k on inst2 => pending = 300k. Changing to 250k fails without adjustment
    await expect(
      useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [
          {
            id: COL_INT_ID,
            clientKey: COL_INT_ID,
            name: 'Interés',
            expenseAccountId: ACC_INTEREST_ID,
            isActive: true,
            sortOrder: 0,
          },
        ],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 450000,
            charges: {},
          },
        ],
        capitalAdjustment: null,
      }),
    ).rejects.toThrow(DomainValidationException);

    // Cannot lower principal below paidPrincipal (200k)
    await expect(
      useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [
          {
            id: COL_INT_ID,
            clientKey: COL_INT_ID,
            name: 'Interés',
            expenseAccountId: ACC_INTEREST_ID,
            isActive: true,
            sortOrder: 0,
          },
        ],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 150000,
            charges: {},
          },
        ],
        capitalAdjustment: {
          type: 'CASH_TRANSFER',
          cashAccountId: ACC_BANK_ID,
          adjustmentDate: '2026-11-20',
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    // Rebaja (-100k) via CASH_TRANSFER credits bank & debits liability; colInt archived if omitted, colSeg physically deleted
    const ctx2 = buildUpdateContext();
    await ctx2.useCase.execute(USER_ID, LOAN_ID, {
      name: 'Préstamo Reestructurado',
      annualRate: 10,
      chargeColumns: [], // omit both: colInt has allocations (archived), colSeg has none (deleted)
      installments: [
        {
          id: INST_2_ID,
          installmentNumber: 2,
          dueDate: '2026-12-05',
          principalAmount: 400000, // pending goes 300k -> 200k => delta = -100k
          charges: {},
        },
      ],
      capitalAdjustment: {
        type: 'CASH_TRANSFER',
        cashAccountId: ACC_BANK_ID,
        adjustmentDate: '2026-11-21',
      },
    });

    expect(ctx2.loanRepository.saveChargeColumn).toHaveBeenCalledWith(
      expect.objectContaining({ id: COL_INT_ID, isActive: false }),
    );
    expect(ctx2.loanRepository.deleteChargeColumn).toHaveBeenCalledWith(COL_SEG_ID);
    expect(ctx2.systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        debitAccountId: ACC_LIABILITY_ID,
        creditAccountId: ACC_BANK_ID,
        amountBase: 100000,
        originModule: 'LOAN',
        originEntityId: LOAN_ID,
      }),
    );
    expect(systemAccountService.postDoubleEntry).not.toHaveBeenCalled();
  });

  it('enforces CATEGORY polarity (INCOME for reduction, EXPENSE for increase) and supports CAPITAL_ADJUSTMENT', async () => {
    const { useCase, loanRepository, systemAccountService } = buildUpdateContext();

    // Increase (+100k) with INCOME category rejected
    await expect(
      useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [
          {
            id: COL_INT_ID,
            clientKey: COL_INT_ID,
            name: 'Interés',
            expenseAccountId: ACC_INTEREST_ID,
            isActive: true,
            sortOrder: 0,
          },
        ],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 600000,
            charges: {},
          },
        ],
        capitalAdjustment: {
          type: 'CATEGORY',
          categoryAccountId: ACC_INCOME_ID,
          adjustmentDate: '2026-11-21',
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    // Increase (+100k) with CAPITAL_ADJUSTMENT debits CAPITAL & credits liability
    const ctxCap = buildUpdateContext();
    await ctxCap.useCase.execute(USER_ID, LOAN_ID, {
      name: 'Préstamo Personal',
      annualRate: 13.5,
      chargeColumns: [
        {
          id: COL_INT_ID,
          clientKey: COL_INT_ID,
          name: 'Interés',
          expenseAccountId: ACC_INTEREST_ID,
          isActive: true,
          sortOrder: 0,
        },
      ],
      installments: [
        {
          id: INST_2_ID,
          installmentNumber: 2,
          dueDate: '2026-12-05',
          principalAmount: 600000,
          charges: {},
        },
      ],
      capitalAdjustment: {
        type: 'CAPITAL_ADJUSTMENT',
        adjustmentDate: '2026-11-21',
      },
    });

    expect(ctxCap.systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        debitAccountId: ACC_CAPITAL_ID,
        creditAccountId: ACC_LIABILITY_ID,
        amountBase: 100000,
      }),
    );
    expect(loanRepository.updateLoan).not.toHaveBeenCalled();
    expect(systemAccountService.postDoubleEntry).not.toHaveBeenCalled();
  });

  it('throws EntityNotFoundException when loan does not exist', async () => {
    const { useCase, loanRepository } = buildUpdateContext();
    loanRepository.findById.mockResolvedValueOnce(null);

    await expect(
      useCase.execute(USER_ID, LOAN_ID, {
        name: 'No existe',
        annualRate: 0,
        chargeColumns: [],
        installments: [
          {
            installmentNumber: 1,
            dueDate: '2026-12-05',
            principalAmount: 100000,
            charges: {},
          },
        ],
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('handles charge column creation, expense validation, deletion guard on allocated installments, paid guards, and settlement', async () => {
    const ctx = buildUpdateContext();
    const accInactiveId = '13131313-1313-4131-8131-131313131313';
    const accNewExpId = '14141414-1414-4141-8141-141414141414';
    const inactiveAcc = new Account(
      accInactiveId,
      USER_ID,
      'Cat Inactiva',
      'INCOME',
      CUR_PYG_ID,
      null,
      'INACTIVE',
      false,
    );
    const newExpAcc = new Account(
      accNewExpId,
      USER_ID,
      'Comisiones',
      'EXPENSE',
      CUR_PYG_ID,
      null,
      'ACTIVE',
      false,
    );
    ctx.accountRepository.findById.mockImplementation(async (id: string) => {
      if (id === ACC_BANK_ID)
        return new Account(
          ACC_BANK_ID,
          USER_ID,
          'Banco',
          'ASSET',
          CUR_PYG_ID,
          null,
          'ACTIVE',
          true,
        );
      if (id === ACC_INTEREST_ID)
        return new Account(
          ACC_INTEREST_ID,
          USER_ID,
          'Int',
          'EXPENSE',
          CUR_PYG_ID,
          null,
          'ACTIVE',
          false,
        );
      if (id === ACC_INSURANCE_ID)
        return new Account(
          ACC_INSURANCE_ID,
          USER_ID,
          'Seg',
          'EXPENSE',
          CUR_PYG_ID,
          null,
          'ACTIVE',
          false,
        );
      if (id === ACC_INCOME_ID)
        return new Account(
          ACC_INCOME_ID,
          USER_ID,
          'Quita',
          'INCOME',
          CUR_PYG_ID,
          null,
          'ACTIVE',
          false,
        );
      if (id === accInactiveId) return inactiveAcc;
      if (id === accNewExpId) return newExpAcc;
      return null;
    });

    // Changing expense account on allocated column fails
    await expect(
      ctx.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [
          {
            id: COL_INT_ID,
            clientKey: COL_INT_ID,
            name: 'Interés',
            expenseAccountId: accNewExpId,
            isActive: true,
            sortOrder: 0,
          },
        ],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 500000,
            charges: {},
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Removing installment with active allocations fails
    await expect(
      ctx.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [],
        installments: [
          {
            installmentNumber: 3,
            dueDate: '2027-01-05',
            principalAmount: 500000,
            charges: {},
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Editing a PAID installment id fails
    await expect(
      ctx.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [],
        installments: [
          {
            id: INST_1_ID,
            installmentNumber: 1,
            dueDate: '2026-11-05',
            principalAmount: 500000,
            charges: {},
          },
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 500000,
            charges: {},
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Reusing a PAID installment number fails
    await expect(
      ctx.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 1,
            dueDate: '2026-12-05',
            principalAmount: 500000,
            charges: {},
          },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);

    // Category not found / inactive / cash on reduction
    const missingCatId = '15151515-1515-4151-8151-151515151515';
    await expect(
      ctx.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 400000,
            charges: {},
          },
        ],
        capitalAdjustment: {
          type: 'CATEGORY',
          categoryAccountId: missingCatId,
          adjustmentDate: '2026-11-21',
        },
      }),
    ).rejects.toThrow(EntityNotFoundException);

    await expect(
      ctx.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 400000,
            charges: {},
          },
        ],
        capitalAdjustment: {
          type: 'CATEGORY',
          categoryAccountId: accInactiveId,
          adjustmentDate: '2026-11-21',
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      ctx.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 400000,
            charges: {},
          },
        ],
        capitalAdjustment: {
          type: 'CATEGORY',
          categoryAccountId: ACC_BANK_ID,
          adjustmentDate: '2026-11-21',
        },
      }),
    ).rejects.toThrow(DomainValidationException);

    // Valid full settlement (inst2 principal lowered to 200k = paidPrincipal) with INCOME category,
    // updating colSeg expenseAccountId (no allocations), adding a new column, and keeping defaultPaymentAccountId
    await ctx.useCase.execute(USER_ID, LOAN_ID, {
      name: 'Préstamo Personal',
      annualRate: 13.5,
      defaultPaymentAccountId: ACC_BANK_ID,
      chargeColumns: [
        {
          id: COL_INT_ID,
          clientKey: 'int-key',
          name: 'Interés',
          expenseAccountId: ACC_INTEREST_ID,
          isActive: false,
          sortOrder: 0,
        },
        {
          id: COL_SEG_ID,
          clientKey: 'seg-key',
          name: 'Seguros',
          expenseAccountId: accNewExpId,
          isActive: true,
          sortOrder: 1,
        },
        {
          clientKey: 'new-key',
          name: 'Comisión',
          expenseAccountId: accNewExpId,
          isActive: true,
          sortOrder: 2,
        },
      ],
      installments: [
        {
          id: INST_2_ID,
          installmentNumber: 2,
          dueDate: '2026-12-05',
          principalAmount: 200000,
          charges: { 'seg-key': 5000, 'new-key': 2000, 'int-key': 1000 },
        },
      ],
      capitalAdjustment: {
        type: 'CATEGORY',
        categoryAccountId: ACC_INCOME_ID,
        adjustmentDate: '2026-11-21',
      },
    });

    expect(ctx.loanRepository.updateLoan).toHaveBeenCalledWith(
      LOAN_ID,
      USER_ID,
      expect.objectContaining({
        status: 'SETTLED',
        defaultPaymentAccountId: ACC_BANK_ID,
      }),
    );
    expect(ctx.loanRepository.saveChargeColumn).toHaveBeenCalledWith(
      expect.objectContaining({ id: COL_SEG_ID, expenseAccountId: accNewExpId }),
    );
    expect(ctx.loanRepository.saveChargeColumn).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Comisión', expenseAccountId: accNewExpId }),
    );
  });

  it('deletes removed unallocated installment and adds a new installment row', async () => {
    const ctx = buildUpdateContext();
    const unallocInstId = '16161616-1616-4161-8161-161616161616';
    const loan = await ctx.loanRepository.findById(LOAN_ID, USER_ID);
    loan!.installments!.push({
      id: unallocInstId,
      loanId: LOAN_ID,
      installmentNumber: 3,
      dueDate: '2027-01-05',
      principalAmount: 100000,
      chargesJson: {},
      allocations: [],
    });

    await ctx.useCase.execute(USER_ID, LOAN_ID, {
      name: 'Préstamo Personal',
      annualRate: 13.5,
      chargeColumns: [],
      installments: [
        {
          id: INST_2_ID,
          installmentNumber: 2,
          dueDate: '2026-12-05',
          principalAmount: 500000,
          charges: {},
        },
        {
          installmentNumber: 4,
          dueDate: '2027-02-05',
          principalAmount: 100000,
          charges: {},
        },
      ],
    });

    expect(ctx.loanRepository.deleteInstallments).toHaveBeenCalledWith([unallocInstId]);
  });

  it('posts ESTIMATE_CORRECTION against CAPITAL without touching cash accounts', async () => {
    const ctx = buildUpdateContext();
    await ctx.useCase.execute(USER_ID, LOAN_ID, {
      name: 'Préstamo Personal',
      annualRate: 18,
      isEstimated: false,
      chargeColumns: [],
      installments: [
        {
          id: INST_2_ID,
          installmentNumber: 2,
          dueDate: '2026-12-05',
          principalAmount: 400000,
          charges: {},
        },
      ],
      capitalAdjustment: {
        type: 'ESTIMATE_CORRECTION',
        adjustmentDate: '2026-12-01',
      },
    });

    expect(ctx.systemAccountService.getOrCreateSystemAccount).toHaveBeenCalledWith(
      USER_ID,
      'CAPITAL',
    );
    expect(ctx.systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        description: expect.stringContaining('Corrección de estimación'),
        debitAccountId: ACC_LIABILITY_ID,
        creditAccountId: ACC_CAPITAL_ID,
      }),
    );
  });

  it('repoints initialTransactionId before deleting old initial transaction on ESTIMATE_CORRECTION (FK RESTRICT)', async () => {
    const ctx = buildUpdateContext();
    const loan = await ctx.loanRepository.findById(LOAN_ID, USER_ID);
    loan!.isEstimated = true;
    loan!.initialTransactionId = 'tx-init-old';
    loan!.initialTransaction = {
      id: 'tx-init-old',
      entries: [
        {
          accountId: ACC_CAPITAL_ID,
          entryType: 'DEBIT',
          amountBase: 500000,
          amountCurrency: 500000,
        },
        {
          accountId: ACC_LIABILITY_ID,
          entryType: 'CREDIT',
          amountBase: 500000,
          amountCurrency: 500000,
        },
      ],
    } as unknown as NonNullable<typeof loan>['initialTransaction'];
    loan!.installments = [
      {
        id: INST_2_ID,
        loanId: LOAN_ID,
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 500000,
        chargesJson: {},
        allocations: [],
      },
    ];
    const callOrder: string[] = [];
    const origUpdateLoan = ctx.loanRepository.updateLoan;
    ctx.loanRepository.updateLoan = jest.fn(async (...args) => {
      callOrder.push('updateLoan');
      return origUpdateLoan(...args);
    });
    const origDeleteTx = ctx.systemAccountService.deleteTransactionWithBalances;
    ctx.systemAccountService.deleteTransactionWithBalances = jest.fn(async (...args) => {
      callOrder.push('deleteTx');
      if (typeof origDeleteTx === 'function') {
        return origDeleteTx(...args);
      }
      return undefined;
    });

    await ctx.useCase.execute(USER_ID, LOAN_ID, {
      name: 'Préstamo Personal',
      annualRate: 18,
      isEstimated: false,
      chargeColumns: [],
      installments: [
        {
          id: INST_2_ID,
          installmentNumber: 2,
          dueDate: '2026-12-05',
          principalAmount: 650000,
          charges: {},
        },
      ],
      capitalAdjustment: {
        type: 'ESTIMATE_CORRECTION',
        adjustmentDate: '2026-12-01',
      },
    });

    expect(callOrder.indexOf('updateLoan')).toBeGreaterThanOrEqual(0);
    expect(callOrder.indexOf('deleteTx')).toBeGreaterThan(callOrder.indexOf('updateLoan'));
  });

  it('remaps newly added custom charge clientKey to persisted column ID in manualOverridesJson (AC-06)', async () => {
    const ctx = buildUpdateContext();
    const newColId = '99999999-1111-4111-8111-111111111111';
    ctx.loanRepository.saveChargeColumn = jest.fn(async (input) => ({
      ...input,
      id: input.id ?? newColId,
    }));

    await ctx.useCase.execute(USER_ID, LOAN_ID, {
      name: 'Préstamo Personal',
      annualRate: 18,
      isEstimated: false,
      chargeColumns: [
        {
          clientKey: 'chg_new_1',
          name: 'Seguro Nuevo',
          expenseAccountId: ACC_INSURANCE_ID,
          isActive: true,
          sortOrder: 0,
          chargeKind: 'fixed',
          ruleValue: 25000,
          includedInPayment: true,
        },
      ],
      installments: [
        {
          id: INST_2_ID,
          installmentNumber: 2,
          dueDate: '2026-12-05',
          principalAmount: 500000,
          charges: { chg_new_1: 40000 },
          manualOverrides: ['chg_new_1', 'date'],
        },
      ],
    });

    expect(ctx.loanRepository.saveInstallments).toHaveBeenCalledWith([
      expect.objectContaining({
        chargesJson: expect.objectContaining({ [newColId]: 40000 }),
        manualOverridesJson: [newColId, 'date'],
      }),
    ]);
  });
});
