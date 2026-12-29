import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { DeleteLoanUseCase } from '@/loans/application/use-cases/delete-loan.use-case';
import { Loan } from '@/loans/domain/models/loan.model';
import { LoanRepository } from '@/loans/domain/repositories/loan.repository';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CUR_PYG_ID = '22222222-2222-4222-8222-222222222222';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const INST_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ALLOC_1_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';
const TX_PAY_ID = '34343434-3434-4343-8343-343434343434';

describe('DeleteLoanUseCase', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  function buildDeleteContext(scenario: 'BLOCKED' | 'CLEAN' | 'WITH_ADJUSTMENTS') {
    const loan: Loan = {
      id: LOAN_ID,
      userId: USER_ID,
      name: 'Préstamo Test',
      currencyId: CUR_PYG_ID,
      initialPrincipal: 1000000,
      annualRate: 0,
      openingDate: '2026-11-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 1,
      liabilityAccountId: ACC_LIABILITY_ID,
      defaultPaymentAccountId: null,
      initialTransactionId: TX_INIT_ID,
      status: 'ACTIVE',
      chargeColumns: [],
      installments:
        scenario === 'BLOCKED'
          ? [
              {
                id: INST_1_ID,
                loanId: LOAN_ID,
                installmentNumber: 1,
                dueDate: '2026-12-01',
                principalAmount: 1000000,
                chargesJson: {},
                allocations: [
                  {
                    id: ALLOC_1_ID,
                    installmentId: INST_1_ID,
                    transactionId: TX_PAY_ID,
                    principalJournalEntryId: null,
                    allocatedPrincipal: 1000000,
                    allocatedChargesJson: {},
                    extraChargesJson: [],
                    principalAdjustmentsJson: [],
                    paidAt: '2026-12-01',
                  },
                ],
              },
            ]
          : [
              {
                id: INST_1_ID,
                loanId: LOAN_ID,
                installmentNumber: 1,
                dueDate: '2026-12-01',
                principalAmount: 1000000,
                chargesJson: {},
                allocations: [],
              },
            ],
      createdAt: new Date(),
    };

    const loanTxs =
      scenario === 'WITH_ADJUSTMENTS'
        ? [
            { id: TX_INIT_ID, originEntityId: LOAN_ID },
            { id: 'tx-adj-1', originEntityId: LOAN_ID },
            { id: 'tx-adj-2', originEntityId: LOAN_ID },
          ]
        : [{ id: TX_INIT_ID, originEntityId: LOAN_ID }];

    const loanRepository = {
      findById: jest.fn().mockResolvedValue(loan),
      findLoanTransactionRefs: jest.fn().mockResolvedValue(loanTxs),
      deleteLoanGraph: jest.fn(
        async (
          _userId: string,
          _loanId: string,
          _liabilityAccountId: string,
          deleteTxs?: () => Promise<void>,
        ) => {
          if (deleteTxs) {
            await deleteTxs();
          }
        },
      ),
    } as unknown as jest.Mocked<LoanRepository>;

    const systemAccountService = {
      deleteTransactionWithBalances: jest.fn().mockResolvedValue(undefined),
    } as unknown as SystemAccountService;

    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    return {
      useCase: new DeleteLoanUseCase(txManager, loanRepository, systemAccountService),
      loanRepository,
      systemAccountService,
    };
  }

  it('blocks deletion when active installment payments exist, and cleanly deletes loans with or without capital adjustments', async () => {
    const blocked = buildDeleteContext('BLOCKED');
    await expect(blocked.useCase.execute(USER_ID, LOAN_ID)).rejects.toThrow(
      DomainValidationException,
    );

    const clean = buildDeleteContext('CLEAN');
    const cleanRes = await clean.useCase.execute(USER_ID, LOAN_ID);
    expect(cleanRes).toEqual({ success: true, action: 'DELETED' });
    expect(clean.loanRepository.deleteLoanGraph).toHaveBeenCalledWith(
      USER_ID,
      LOAN_ID,
      ACC_LIABILITY_ID,
      expect.any(Function),
    );
    expect(clean.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
      USER_ID,
      TX_INIT_ID,
    );

    const withAdj = buildDeleteContext('WITH_ADJUSTMENTS');
    const adjRes = await withAdj.useCase.execute(USER_ID, LOAN_ID);
    expect(adjRes).toEqual({ success: true, action: 'DELETED' });
    expect(withAdj.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledTimes(3);
    expect(withAdj.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
      USER_ID,
      TX_INIT_ID,
    );
    expect(withAdj.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
      USER_ID,
      'tx-adj-1',
    );
    expect(withAdj.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
      USER_ID,
      'tx-adj-2',
    );
  });

  it('throws EntityNotFoundException when loan does not exist', async () => {
    const loanRepository = {
      findById: jest.fn().mockResolvedValue(null),
    } as unknown as jest.Mocked<LoanRepository>;
    const txManager = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;
    const useCase = new DeleteLoanUseCase(txManager, loanRepository, {} as SystemAccountService);
    await expect(useCase.execute(USER_ID, 'missing-id')).rejects.toThrow(EntityNotFoundException);
  });
});
