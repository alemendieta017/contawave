import { getLatestDeletableLoanAllocation } from '@sistema-contable/shared';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { DeleteLoanPaymentUseCase } from '@/loans/application/use-cases/delete-loan-payment.use-case';
import { GetLoansUseCase } from '@/loans/application/use-cases/get-loans.use-case';
import { Loan, LoanAllocationWithParent, LoanInstallment } from '@/loans/domain/models/loan.model';
import { LoanRepository } from '@/loans/domain/repositories/loan.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CUR_PYG_ID = '22222222-2222-4222-8222-222222222222';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const INST_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const INST_2_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ALLOC_1_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';
const TX_PAY_ID = '34343434-3434-4343-8343-343434343434';

describe('DeleteLoanPaymentUseCase (LIFO & Clean Delete)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function buildLoan(status: 'ACTIVE' | 'SETTLED' = 'ACTIVE'): Loan {
    return {
      id: LOAN_ID,
      userId: USER_ID,
      name: 'Préstamo Personal',
      currencyId: CUR_PYG_ID,
      currency: { id: CUR_PYG_ID, code: 'PYG', symbol: '₲', decimalPlaces: 0, rateToBase: 1 },
      initialPrincipal: 1000000,
      annualRate: 0,
      openingDate: '2026-10-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 2,
      liabilityAccountId: ACC_LIABILITY_ID,
      defaultPaymentAccountId: null,
      initialTransactionId: TX_INIT_ID,
      status,
      chargeColumns: [],
      installments: [],
      createdAt: new Date(),
    };
  }

  it('deletes payment cleanly without contra-entries, restores principal adjustments, and flips SETTLED -> ACTIVE', async () => {
    const loan = buildLoan('SETTLED');

    const allocation: LoanAllocationWithParent = {
      id: ALLOC_1_ID,
      installmentId: INST_1_ID,
      transactionId: TX_PAY_ID,
      principalJournalEntryId: null,
      allocatedPrincipal: 495000,
      allocatedChargesJson: {},
      extraChargesJson: [],
      principalAdjustmentsJson: [
        { installmentId: INST_1_ID, deltaPrincipal: -5000 },
        { installmentId: INST_2_ID, deltaPrincipal: 5000 },
      ],
      paidAt: '2026-11-05',
      installment: {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 495000,
        chargesJson: {},
        allocations: [],
        loan,
      },
    };

    const inst1: LoanInstallment = {
      id: INST_1_ID,
      loanId: LOAN_ID,
      installmentNumber: 1,
      dueDate: '2026-11-05',
      principalAmount: 495000,
      chargesJson: {},
      allocations: [allocation],
    };
    const inst2: LoanInstallment = {
      id: INST_2_ID,
      loanId: LOAN_ID,
      installmentNumber: 2,
      dueDate: '2026-12-05',
      principalAmount: 505000,
      chargesJson: {},
      allocations: [],
    };

    const loanRepository = {
      findAllocationWithLoan: jest.fn().mockResolvedValue(allocation),
      findInstallmentsByLoanId: jest.fn().mockResolvedValue([inst1, inst2]),
      saveInstallments: jest.fn().mockResolvedValue([inst1, inst2]),
      deletePaymentAllocation: jest.fn().mockResolvedValue(undefined),
      updateLoan: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<LoanRepository>;

    const systemAccountService = {
      deleteTransactionWithBalances: jest.fn().mockResolvedValue(undefined),
    } as unknown as SystemAccountService;

    const getLoansUseCase = {
      getById: jest.fn().mockResolvedValue({ id: LOAN_ID, status: 'ACTIVE' }),
    } as unknown as GetLoansUseCase;

    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const useCase = new DeleteLoanPaymentUseCase(
      txManager,
      loanRepository,
      systemAccountService,
      getLoansUseCase,
    );

    await useCase.execute(USER_ID, ALLOC_1_ID);

    expect(loanRepository.findAllocationWithLoan).toHaveBeenCalledTimes(1);
    expect(loanRepository.findAllocationWithLoan).toHaveBeenCalledWith(ALLOC_1_ID);
    expect(inst1.principalAmount).toBe(500000);
    expect(inst2.principalAmount).toBe(500000);
    expect(loanRepository.saveInstallments).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ id: INST_1_ID, principalAmount: 500000 }),
        expect.objectContaining({ id: INST_2_ID, principalAmount: 500000 }),
      ]),
    );
    expect(loanRepository.deletePaymentAllocation).toHaveBeenCalledWith(ALLOC_1_ID);
    expect(systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
      USER_ID,
      TX_PAY_ID,
    );
    expect(loanRepository.updateLoan).toHaveBeenCalledWith(LOAN_ID, USER_ID, { status: 'ACTIVE' });
  });

  it('enforces strict LIFO across installments and intra-installment, and deletes cleanly in reverse order', async () => {
    const ALLOC_2_ID = '13131313-1313-4131-8131-131313131313';
    const ALLOC_3_ID = '14141414-1414-4141-8141-141414141414';
    const TX_2_ID = '23232323-2323-4232-8232-232323232323';
    const TX_3_ID = '24242424-2424-4242-8242-242424242424';

    const loan = buildLoan('ACTIVE');

    const inst1Base: LoanInstallment = {
      id: INST_1_ID,
      loanId: LOAN_ID,
      installmentNumber: 1,
      dueDate: '2026-11-05',
      principalAmount: 500000,
      chargesJson: {},
      allocations: [],
    };
    const inst2Base: LoanInstallment = {
      id: INST_2_ID,
      loanId: LOAN_ID,
      installmentNumber: 2,
      dueDate: '2026-12-05',
      principalAmount: 500000,
      chargesJson: {},
      allocations: [],
    };

    const alloc1: LoanAllocationWithParent = {
      id: ALLOC_1_ID,
      installmentId: INST_1_ID,
      transactionId: TX_PAY_ID,
      principalJournalEntryId: null,
      allocatedPrincipal: 500000,
      allocatedChargesJson: {},
      extraChargesJson: [],
      principalAdjustmentsJson: [],
      paidAt: '2026-11-05',
      createdAt: new Date('2026-11-05T10:00:00Z'),
      installment: { ...inst1Base, loan },
    };

    const alloc2Old: LoanAllocationWithParent = {
      id: ALLOC_2_ID,
      installmentId: INST_2_ID,
      transactionId: TX_2_ID,
      principalJournalEntryId: null,
      allocatedPrincipal: 200000,
      allocatedChargesJson: {},
      extraChargesJson: [],
      principalAdjustmentsJson: [],
      paidAt: '2026-12-01',
      createdAt: new Date('2026-12-01T10:00:00Z'),
      installment: { ...inst2Base, loan },
    };

    const alloc2New: LoanAllocationWithParent = {
      id: ALLOC_3_ID,
      installmentId: INST_2_ID,
      transactionId: TX_3_ID,
      principalJournalEntryId: null,
      allocatedPrincipal: 300000,
      allocatedChargesJson: {},
      extraChargesJson: [],
      principalAdjustmentsJson: [],
      paidAt: '2026-12-05',
      createdAt: new Date('2026-12-05T10:00:00Z'),
      installment: { ...inst2Base, loan },
    };

    inst1Base.allocations = [alloc1];
    inst2Base.allocations = [alloc2Old, alloc2New];

    const allocMap = new Map<string, LoanAllocationWithParent>([
      [ALLOC_1_ID, alloc1],
      [ALLOC_2_ID, alloc2Old],
      [ALLOC_3_ID, alloc2New],
    ]);

    const loanRepository = {
      findAllocationWithLoan: jest.fn(async (id: string) => allocMap.get(id) ?? null),
      findInstallmentsByLoanId: jest.fn(async () => [inst1Base, inst2Base]),
      deletePaymentAllocation: jest.fn(async (id: string) => {
        if (id === ALLOC_3_ID) {
          inst2Base.allocations = inst2Base.allocations.filter((a) => a.id !== ALLOC_3_ID);
        } else if (id === ALLOC_2_ID) {
          inst2Base.allocations = inst2Base.allocations.filter((a) => a.id !== ALLOC_2_ID);
        } else if (id === ALLOC_1_ID) {
          inst1Base.allocations = inst1Base.allocations.filter((a) => a.id !== ALLOC_1_ID);
        }
      }),
      updateLoan: jest.fn().mockResolvedValue(undefined),
    } as unknown as jest.Mocked<LoanRepository>;

    const systemAccountService = {
      deleteTransactionWithBalances: jest.fn().mockResolvedValue(undefined),
    } as unknown as SystemAccountService;

    const getLoansUseCase = {
      getById: jest.fn().mockResolvedValue({ id: LOAN_ID, status: 'ACTIVE' }),
    } as unknown as GetLoansUseCase;

    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const useCase = new DeleteLoanPaymentUseCase(
      txManager,
      loanRepository,
      systemAccountService,
      getLoansUseCase,
    );

    // 1. Reject deleting #1 when #2 has allocations
    await expect(useCase.execute(USER_ID, ALLOC_1_ID)).rejects.toThrow(
      /Solo podés eliminar el pago más reciente del préstamo \(cuota #2\)/i,
    );

    // 2. Reject deleting older partial allocation alloc2Old when alloc2New exists on #2
    await expect(useCase.execute(USER_ID, ALLOC_2_ID)).rejects.toThrow(
      /Solo podés eliminar el pago más reciente del préstamo \(cuota #2\)/i,
    );
    expect(loanRepository.deletePaymentAllocation).not.toHaveBeenCalled();

    // 3. Delete in strict LIFO order: alloc2New -> alloc2Old -> alloc1
    await useCase.execute(USER_ID, ALLOC_3_ID);
    expect(systemAccountService.deleteTransactionWithBalances).toHaveBeenLastCalledWith(
      USER_ID,
      TX_3_ID,
    );

    await useCase.execute(USER_ID, ALLOC_2_ID);
    expect(systemAccountService.deleteTransactionWithBalances).toHaveBeenLastCalledWith(
      USER_ID,
      TX_2_ID,
    );

    await useCase.execute(USER_ID, ALLOC_1_ID);
    expect(systemAccountService.deleteTransactionWithBalances).toHaveBeenLastCalledWith(
      USER_ID,
      TX_PAY_ID,
    );
    expect(loanRepository.deletePaymentAllocation).toHaveBeenCalledTimes(3);
  });

  it('fails closed when getLatestDeletableLoanAllocation returns null', async () => {
    const loan = buildLoan('ACTIVE');

    const allocation: LoanAllocationWithParent = {
      id: ALLOC_1_ID,
      installmentId: INST_1_ID,
      transactionId: TX_PAY_ID,
      principalJournalEntryId: null,
      allocatedPrincipal: 500000,
      allocatedChargesJson: {},
      extraChargesJson: [],
      principalAdjustmentsJson: [],
      paidAt: '2026-11-05',
      createdAt: new Date('2026-11-05T10:00:00Z'),
      installment: {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 500000,
        chargesJson: {},
        allocations: [],
        loan,
      },
    };

    const loanRepository = {
      findAllocationWithLoan: jest.fn().mockResolvedValue(allocation),
      findInstallmentsByLoanId: jest.fn().mockResolvedValue([]),
      deletePaymentAllocation: jest.fn(),
    } as unknown as jest.Mocked<LoanRepository>;

    const systemAccountService = {
      deleteTransactionWithBalances: jest.fn(),
    } as unknown as SystemAccountService;

    const getLoansUseCase = {
      getById: jest.fn(),
    } as unknown as GetLoansUseCase;

    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const useCase = new DeleteLoanPaymentUseCase(
      txManager,
      loanRepository,
      systemAccountService,
      getLoansUseCase,
    );

    await expect(useCase.execute(USER_ID, ALLOC_1_ID)).rejects.toThrow(DomainValidationException);
    expect(loanRepository.deletePaymentAllocation).not.toHaveBeenCalled();
    expect(systemAccountService.deleteTransactionWithBalances).not.toHaveBeenCalled();
  });

  it('rejects deleting legacy allocation with principalAdjustmentsJson if affected installments cannot be restored intact', async () => {
    const loan = buildLoan('ACTIVE');

    const allocation: LoanAllocationWithParent = {
      id: ALLOC_1_ID,
      installmentId: INST_1_ID,
      transactionId: TX_PAY_ID,
      principalJournalEntryId: null,
      allocatedPrincipal: 495000,
      allocatedChargesJson: {},
      extraChargesJson: [],
      principalAdjustmentsJson: [
        { installmentId: INST_1_ID, deltaPrincipal: -5000 },
        { installmentId: INST_2_ID, deltaPrincipal: 5000 },
      ],
      paidAt: '2026-11-05',
      createdAt: new Date('2026-11-05T10:00:00Z'),
      installment: {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 495000,
        chargesJson: {},
        allocations: [],
        loan,
      },
    };

    const inst1: LoanInstallment = {
      id: INST_1_ID,
      loanId: LOAN_ID,
      installmentNumber: 1,
      dueDate: '2026-11-05',
      principalAmount: 495000,
      chargesJson: {},
      allocations: [allocation],
    };

    const loanRepoMissing = {
      findAllocationWithLoan: jest.fn().mockResolvedValue(allocation),
      findInstallmentsByLoanId: jest.fn().mockResolvedValue([inst1]), // inst2 missing (!allExist)
      deletePaymentAllocation: jest.fn(),
    } as unknown as jest.Mocked<LoanRepository>;

    const systemAccountService = {
      deleteTransactionWithBalances: jest.fn(),
    } as unknown as SystemAccountService;

    const getLoansUseCase = {
      getById: jest.fn(),
    } as unknown as GetLoansUseCase;

    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const useCaseMissing = new DeleteLoanPaymentUseCase(
      txManager,
      loanRepoMissing,
      systemAccountService,
      getLoansUseCase,
    );

    await expect(useCaseMissing.execute(USER_ID, ALLOC_1_ID)).rejects.toThrow(
      DomainValidationException,
    );
    expect(loanRepoMissing.deletePaymentAllocation).not.toHaveBeenCalled();
    expect(systemAccountService.deleteTransactionWithBalances).not.toHaveBeenCalled();

    // Case 2: !canRestoreAll (inst2 principal was reduced below 5000 so subtracting +5000 drops below minUnit)
    const inst2Reduced: LoanInstallment = {
      id: INST_2_ID,
      loanId: LOAN_ID,
      installmentNumber: 2,
      dueDate: '2026-12-05',
      principalAmount: 3000,
      chargesJson: {},
      allocations: [],
    };
    const loanRepoCantRestore = {
      findAllocationWithLoan: jest.fn().mockResolvedValue(allocation),
      findInstallmentsByLoanId: jest.fn().mockResolvedValue([inst1, inst2Reduced]),
      deletePaymentAllocation: jest.fn(),
    } as unknown as jest.Mocked<LoanRepository>;

    const useCaseCantRestore = new DeleteLoanPaymentUseCase(
      txManager,
      loanRepoCantRestore,
      systemAccountService,
      getLoansUseCase,
    );

    await expect(useCaseCantRestore.execute(USER_ID, ALLOC_1_ID)).rejects.toThrow(
      DomainValidationException,
    );
    expect(loanRepoCantRestore.deletePaymentAllocation).not.toHaveBeenCalled();
    expect(systemAccountService.deleteTransactionWithBalances).not.toHaveBeenCalled();
  });

  describe('getLatestDeletableLoanAllocation helper', () => {
    it('returns null for empty list or installments without allocations', () => {
      expect(getLatestDeletableLoanAllocation([])).toBeNull();
      expect(
        getLatestDeletableLoanAllocation([
          { id: 'inst-1', installmentNumber: 1, dueDate: '2026-11-05', allocations: [] },
          { id: 'inst-2', installmentNumber: 2, dueDate: '2026-12-05', allocations: null },
        ]),
      ).toBeNull();
    });

    it('selects highest installmentNumber DESC and breaks ties by dueDate DESC', () => {
      const resByNumber = getLatestDeletableLoanAllocation([
        {
          id: 'inst-1',
          installmentNumber: 1,
          dueDate: '2026-12-10',
          allocations: [{ id: 'a1', paidAt: '2026-12-10', createdAt: '2026-12-10T10:00:00Z' }],
        },
        {
          id: 'inst-2',
          installmentNumber: 2,
          dueDate: '2026-11-05',
          allocations: [{ id: 'a2', paidAt: '2026-11-05', createdAt: '2026-11-05T10:00:00Z' }],
        },
      ]);
      expect(resByNumber?.allocationId).toBe('a2');

      const resByDueDate = getLatestDeletableLoanAllocation([
        {
          id: 'inst-2a',
          installmentNumber: 2,
          dueDate: new Date('2026-11-05T00:00:00Z'),
          allocations: [{ id: 'a2a', paidAt: '2026-11-05', createdAt: '2026-11-05T10:00:00Z' }],
        },
        {
          id: 'inst-2b',
          installmentNumber: 2,
          dueDate: new Date('2026-12-05T00:00:00Z'),
          allocations: [{ id: 'a2b', paidAt: '2026-12-05', createdAt: '2026-12-05T10:00:00Z' }],
        },
      ]);
      expect(resByDueDate?.allocationId).toBe('a2b');
    });

    it('orders intra-installment allocations by createdAt DESC (including retroactive paidAt), then paidAt DESC, then id DESC', () => {
      // Retroactive payment: createdAt is newer even though paidAt is earlier
      const retroactive = getLatestDeletableLoanAllocation([
        {
          id: 'inst-1',
          installmentNumber: 1,
          dueDate: '2026-11-05',
          allocations: [
            { id: 'alloc-old', paidAt: '2026-11-20', createdAt: '2026-11-20T10:00:00Z' },
            { id: 'alloc-retro', paidAt: '2026-11-01', createdAt: '2026-11-25T10:00:00.000Z' },
          ],
        },
      ]);
      expect(retroactive?.allocationId).toBe('alloc-retro');

      // Tie on createdAt (equivalent ISO Z vs .000Z) -> tie-break by paidAt DESC
      const tieCreated = getLatestDeletableLoanAllocation([
        {
          id: 'inst-1',
          installmentNumber: 1,
          dueDate: '2026-11-05',
          allocations: [
            { id: 'alloc-earlier', paidAt: '2026-11-02', createdAt: '2026-11-20T10:00:00Z' },
            { id: 'alloc-later', paidAt: '2026-11-05', createdAt: '2026-11-20T10:00:00.000Z' },
          ],
        },
      ]);
      expect(tieCreated?.allocationId).toBe('alloc-later');

      // Tie on createdAt (null/undefined/invalid Date) and paidAt -> tie-break by id DESC and safe createdAt: ''
      const tiePaidAndInvalid = getLatestDeletableLoanAllocation([
        {
          id: 'inst-1',
          installmentNumber: 1,
          dueDate: '2026-11-05',
          allocations: [
            { id: 'alloc-a', paidAt: '2026-11-05', createdAt: null },
            { id: 'alloc-b', paidAt: '2026-11-05', createdAt: new Date('invalid') },
          ],
        },
      ]);
      expect(tiePaidAndInvalid).toEqual({
        allocationId: 'alloc-b',
        installmentId: 'inst-1',
        installmentNumber: 1,
        paidAt: '2026-11-05',
        createdAt: '',
      });
    });
  });
});
