import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { GetLoansUseCase } from '@/loans/application/use-cases/get-loans.use-case';
import { PayLoanInstallmentUseCase } from '@/loans/application/use-cases/pay-loan-installment.use-case';
import { calculateLoanInstallmentDerived } from '@/loans/domain/calculators/loan-calculator';
import { Loan, LoanInstallment, LoanInstallmentWithParent } from '@/loans/domain/models/loan.model';
import { LoanRepository } from '@/loans/domain/repositories/loan.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CUR_PYG_ID = '22222222-2222-4222-8222-222222222222';
const ACC_BANK_ID = '44444444-4444-4444-8444-444444444444';
const ACC_INTEREST_ID = '66666666-6666-4666-8666-666666666666';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COL_INT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const INST_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const INST_2_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ALLOC_1_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';
const TX_PAY_ID = '34343434-3434-4343-8343-343434343434';

describe('PayLoanInstallmentUseCase (FIFO, Extra Charges & Settle)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function buildPayContext(
    instOverrides?: Partial<LoanInstallment>,
    allInstsOverride?: LoanInstallment[],
  ) {
    const loan: Loan = {
      id: LOAN_ID,
      userId: USER_ID,
      name: 'Préstamo Personal',
      currencyId: CUR_PYG_ID,
      currency: { id: CUR_PYG_ID, code: 'PYG', symbol: '₲', decimalPlaces: 0, rateToBase: 1 },
      initialPrincipal: 1000000,
      annualRate: 12,
      openingDate: '2026-11-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 1,
      liabilityAccountId: ACC_LIABILITY_ID,
      defaultPaymentAccountId: ACC_BANK_ID,
      initialTransactionId: TX_INIT_ID,
      status: 'ACTIVE',
      chargeColumns: [
        {
          id: COL_INT_ID,
          loanId: LOAN_ID,
          name: 'Interés',
          expenseAccountId: ACC_INTEREST_ID,
          isActive: true,
          sortOrder: 0,
        },
      ],
      installments: [],
      createdAt: new Date(),
    };

    const installment: LoanInstallmentWithParent = {
      id: INST_1_ID,
      loanId: LOAN_ID,
      installmentNumber: 1,
      dueDate: '2026-12-05',
      principalAmount: 1000000,
      chargesJson: { [COL_INT_ID]: 120000 },
      allocations: [],
      loan,
      ...instOverrides,
    };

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
      'Intereses y Cargos Financieros',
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

    const scheduleList: LoanInstallment[] = allInstsOverride || [installment];

    const loanRepository = {
      findInstallmentWithLoan: jest.fn().mockResolvedValue(installment),
      findInstallmentsByLoanId: jest.fn().mockResolvedValue(scheduleList),
      createPaymentAllocation: jest.fn(async (input) => ({
        id: ALLOC_1_ID,
        ...input,
      })),
      updateLoan: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<LoanRepository>;

    const accountRepository = {
      findById: jest.fn(async (id: string) => {
        if (id === ACC_INTEREST_ID) return interestAcc;
        if (id === ACC_BANK_ID) return bankAcc;
        return null;
      }),
    } as unknown as jest.Mocked<AccountRepository>;

    const systemAccountService = {
      getOrCreateSystemAccount: jest.fn(),
      postMultiEntry: jest.fn(async (_u: string, params: { entries: any[] }) => ({
        transaction: { id: TX_PAY_ID },
        entries: params.entries.map((entry, i) => ({
          id: `je-${i + 1}`,
          ...entry,
        })),
      })),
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
      useCase: new PayLoanInstallmentUseCase(
        txManager,
        loanRepository,
        accountRepository,
        systemAccountService,
        getLoansUseCase,
        userCurrencyService,
      ),
      loanRepository,
      loan,
      installment,
      systemAccountService,
    };
  }

  it('emits balanced multi-entry with one-off extraCharges and marks loan SETTLED on full principal settlement', async () => {
    const { useCase, loanRepository, systemAccountService } = buildPayContext();

    await useCase.execute(USER_ID, INST_1_ID, {
      paymentAccountId: ACC_BANK_ID,
      paidAt: '2026-12-05',
      allocatedPrincipal: 1000000,
      allocatedCharges: { [COL_INT_ID]: 140000 }, // mora > scheduled 120000 allowed
      extraCharges: [
        {
          label: 'Comisión por gestión',
          expenseAccountId: ACC_INTEREST_ID,
          amount: 25000,
        },
      ],
    });

    expect(systemAccountService.postMultiEntry).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        entries: [
          { accountId: ACC_LIABILITY_ID, entryType: 'DEBIT', amountBase: 1000000 },
          { accountId: ACC_INTEREST_ID, entryType: 'DEBIT', amountBase: 140000 },
          { accountId: ACC_INTEREST_ID, entryType: 'DEBIT', amountBase: 25000 },
          { accountId: ACC_BANK_ID, entryType: 'CREDIT', amountBase: 1165000 },
        ],
        originModule: 'LOAN',
        originEntityId: LOAN_ID,
      }),
    );
    expect(loanRepository.createPaymentAllocation).toHaveBeenCalledWith(
      expect.objectContaining({
        principalJournalEntryId: 'je-1',
        allocatedPrincipal: 1000000,
        extraChargesJson: [
          {
            label: 'Comisión por gestión',
            expenseAccountId: ACC_INTEREST_ID,
            amount: 25000,
          },
        ],
      }),
    );
    expect(loanRepository.updateLoan).toHaveBeenCalledWith(LOAN_ID, USER_ID, {
      status: 'SETTLED',
    });
  });

  it('enforces strict FIFO: rejects paying future installment #2 while #1 is pending', async () => {
    const inst1: LoanInstallment = {
      id: INST_1_ID,
      loanId: LOAN_ID,
      installmentNumber: 1,
      dueDate: '2026-11-05',
      principalAmount: 500000,
      chargesJson: { [COL_INT_ID]: 60000 },
      allocations: [],
    };
    const inst2: LoanInstallment = {
      id: INST_2_ID,
      loanId: LOAN_ID,
      installmentNumber: 2,
      dueDate: '2026-12-05',
      principalAmount: 500000,
      chargesJson: { [COL_INT_ID]: 50000 },
      allocations: [],
    };

    const { useCase } = buildPayContext(
      { id: INST_2_ID, installmentNumber: 2, dueDate: '2026-12-05', principalAmount: 500000 },
      [inst1, inst2],
    );

    await expect(
      useCase.execute(USER_ID, INST_2_ID, {
        paymentAccountId: ACC_BANK_ID,
        paidAt: '2026-11-05',
        allocatedPrincipal: 500000,
        allocatedCharges: { [COL_INT_ID]: 50000 },
      }),
    ).rejects.toThrow(/próxima cuota exigible \(#1\)/i);
  });

  it('rejects paying more than pendingPrincipal (guiding to Adelantar / Cancelar) without mutating installments or CAPITAL', async () => {
    const inst1: LoanInstallment = {
      id: INST_1_ID,
      loanId: LOAN_ID,
      installmentNumber: 1,
      dueDate: '2026-11-05',
      principalAmount: 500000,
      chargesJson: { [COL_INT_ID]: 60000 },
      allocations: [],
    };
    const inst2: LoanInstallment = {
      id: INST_2_ID,
      loanId: LOAN_ID,
      installmentNumber: 2,
      dueDate: '2026-12-05',
      principalAmount: 500000,
      chargesJson: { [COL_INT_ID]: 50000 },
      allocations: [],
    };

    const { useCase, loanRepository, systemAccountService } = buildPayContext(
      { id: INST_1_ID, installmentNumber: 1, dueDate: '2026-11-05', principalAmount: 500000 },
      [inst1, inst2],
    );

    let caughtError: unknown;
    try {
      await useCase.execute(USER_ID, INST_1_ID, {
        paymentAccountId: ACC_BANK_ID,
        paidAt: '2026-11-05',
        allocatedPrincipal: 550000,
        allocatedCharges: { [COL_INT_ID]: 60000 },
      });
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(DomainValidationException);
    expect((caughtError as Error).message).toMatch(/Adelantar \/ Cancelar/i);

    expect(inst1.principalAmount).toBe(500000);
    expect(inst2.principalAmount).toBe(500000);
    expect(loanRepository.createPaymentAllocation).not.toHaveBeenCalled();
    expect(systemAccountService.getOrCreateSystemAccount).not.toHaveBeenCalled();
  });

  it('records partial payment deterministically without mutating principalAmount or touching CAPITAL', async () => {
    const inst1: LoanInstallment = {
      id: INST_1_ID,
      loanId: LOAN_ID,
      installmentNumber: 1,
      dueDate: '2026-11-05',
      principalAmount: 500000,
      chargesJson: { [COL_INT_ID]: 60000 },
      allocations: [],
    };
    const inst2: LoanInstallment = {
      id: INST_2_ID,
      loanId: LOAN_ID,
      installmentNumber: 2,
      dueDate: '2026-12-05',
      principalAmount: 500000,
      chargesJson: { [COL_INT_ID]: 50000 },
      allocations: [],
    };

    const { useCase, loanRepository, loan, systemAccountService } = buildPayContext(
      { id: INST_1_ID, installmentNumber: 1, dueDate: '2026-11-05', principalAmount: 500000 },
      [inst1, inst2],
    );

    await useCase.execute(USER_ID, INST_1_ID, {
      paymentAccountId: ACC_BANK_ID,
      paidAt: '2026-11-05',
      allocatedPrincipal: 495000,
      allocatedCharges: { [COL_INT_ID]: 65000 },
    });

    expect(inst1.principalAmount).toBe(500000);
    expect(inst2.principalAmount).toBe(500000);
    expect(loanRepository.updateLoan).not.toHaveBeenCalled();
    expect(loan.status).toBe('ACTIVE');
    expect(systemAccountService.getOrCreateSystemAccount).not.toHaveBeenCalled();
    expect(loanRepository.createPaymentAllocation).toHaveBeenCalledWith(
      expect.objectContaining({
        allocatedPrincipal: 495000,
        principalAdjustmentsJson: [],
      }),
    );

    const savedAllocation = await (loanRepository.createPaymentAllocation as jest.Mock).mock
      .results[0].value;
    const derivedAfterPartial = calculateLoanInstallmentDerived(
      { ...inst1, allocations: [savedAllocation] },
      loan.chargeColumns,
    );
    expect(derivedAfterPartial.status).toBe('PARTIAL');
    expect(derivedAfterPartial.pendingPrincipal).toBe(5000);

    expect(systemAccountService.postMultiEntry).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        entries: [
          { accountId: ACC_LIABILITY_ID, entryType: 'DEBIT', amountBase: 495000 },
          { accountId: ACC_INTEREST_ID, entryType: 'DEBIT', amountBase: 65000 },
          { accountId: ACC_BANK_ID, entryType: 'CREDIT', amountBase: 560000 },
        ],
      }),
    );
  });

  it('allows charges-only payment with principalJournalEntryId = null and rejects principal overpayment', async () => {
    const { useCase, loanRepository } = buildPayContext();

    await useCase.execute(USER_ID, INST_1_ID, {
      paymentAccountId: ACC_BANK_ID,
      paidAt: '2026-12-05',
      allocatedPrincipal: 0,
      allocatedCharges: { [COL_INT_ID]: 120000 },
    });

    expect(loanRepository.createPaymentAllocation).toHaveBeenCalledWith(
      expect.objectContaining({
        principalJournalEntryId: null,
        allocatedPrincipal: 0,
      }),
    );

    await expect(
      useCase.execute(USER_ID, INST_1_ID, {
        paymentAccountId: ACC_BANK_ID,
        paidAt: '2026-12-05',
        allocatedPrincipal: 1000001,
        allocatedCharges: {},
      }),
    ).rejects.toThrow(DomainValidationException);
  });
});
