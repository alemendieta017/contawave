import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { GetLoansUseCase } from '@/loans/application/use-cases/get-loans.use-case';
import { Loan } from '@/loans/domain/models/loan.model';
import { LoanRepository } from '@/loans/domain/repositories/loan.repository';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('GetLoansUseCase', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const loanId = '22222222-2222-4222-8222-222222222222';
  const curUsdId = '33333333-3333-4333-8333-333333333333';

  let loanRepository: jest.Mocked<LoanRepository>;
  let userCurrencyService: jest.Mocked<UserCurrencyService>;
  let useCase: GetLoansUseCase;

  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-11-16T01:30:00.000Z'));

    loanRepository = {
      findByUser: jest.fn(),
      findById: jest.fn(),
      findLoanTransactionRefs: jest.fn(),
    } as unknown as jest.Mocked<LoanRepository>;

    userCurrencyService = {
      getRateMapForUser: jest.fn(),
      getRateToBase: jest.fn(),
    } as unknown as jest.Mocked<UserCurrencyService>;

    useCase = new GetLoansUseCase(loanRepository, userCurrencyService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('skips transaction refs and FX map lookups when user has no loans', async () => {
    loanRepository.findByUser.mockResolvedValue([]);

    const res = await useCase.list(userId);

    expect(loanRepository.findLoanTransactionRefs).not.toHaveBeenCalled();
    expect(userCurrencyService.getRateMapForUser).not.toHaveBeenCalled();
    expect(res.loans).toEqual([]);
    expect(res.kpis.activeLoansCount).toBe(0);
    expect(res.kpis.totalPendingPrincipalBase).toBe(0);
  });

  it('lists loans with FX rates, capitalAdjustmentsCount, and KPIs respecting timezoneOffset', async () => {
    const sampleLoan: Loan = {
      id: loanId,
      userId,
      name: 'Préstamo USD',
      currencyId: curUsdId,
      currency: { id: curUsdId, code: 'USD', symbol: '$', decimalPlaces: 2, rateToBase: 7000 },
      initialPrincipal: 1000,
      annualRate: 10,
      openingDate: '2026-10-15',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 2,
      liabilityAccountId: 'liab-1',
      defaultPaymentAccountId: 'bank-1',
      initialTransactionId: 'tx-init',
      status: 'ACTIVE',
      chargeColumns: [],
      installments: [
        {
          id: 'inst-1',
          loanId,
          installmentNumber: 1,
          dueDate: '2026-11-15', // Today in UTC-3 (offset 180) at 2026-11-16T01:30Z
          principalAmount: 500,
          chargesJson: {},
          allocations: [
            {
              id: 'alloc-1',
              installmentId: 'inst-1',
              transactionId: 'tx-alloc-1',
              principalJournalEntryId: 'je-1',
              allocatedPrincipal: 200,
              allocatedChargesJson: {},
              extraChargesJson: [],
              principalAdjustmentsJson: [],
              paidAt: '2026-11-10',
            },
          ],
        },
        {
          id: 'inst-2',
          loanId,
          installmentNumber: 2,
          dueDate: '2026-12-15',
          principalAmount: 500,
          chargesJson: {},
          allocations: [],
        },
      ],
      createdAt: new Date('2026-10-15T00:00:00.000Z'),
    };

    loanRepository.findByUser.mockResolvedValue([sampleLoan]);
    loanRepository.findLoanTransactionRefs.mockResolvedValue([
      { id: 'tx-init', originEntityId: loanId },
      { id: 'tx-alloc-1', originEntityId: loanId },
      { id: 'tx-cap-adj-1', originEntityId: loanId }, // counts as capital adjustment
      { id: 'tx-other-loan', originEntityId: 'other-loan' }, // ignored
    ]);
    userCurrencyService.getRateMapForUser.mockResolvedValue(new Map([[curUsdId, 7500]]));

    const res = await useCase.list(userId, 180);

    expect(res.loans).toHaveLength(1);
    expect(res.loans[0].rateToBase).toBe(7500);
    expect(res.loans[0].capitalAdjustmentsCount).toBe(1);
    expect(res.loans[0].isNextOverdue).toBe(false);
    expect(res.kpis.activeLoansCount).toBe(1);
    expect(res.kpis.totalPendingPrincipalBase).toBe(800 * 7500);
  });

  it('gets loan by ID with FX rate and capitalAdjustmentsCount', async () => {
    const sampleLoan: Loan = {
      id: loanId,
      userId,
      name: 'Préstamo Local',
      currencyId: 'pyg',
      initialPrincipal: 500000,
      annualRate: 0,
      openingDate: '2026-10-01',
      startInstallmentNumber: 1,
      totalInstallmentsCount: 1,
      liabilityAccountId: 'liab-1',
      defaultPaymentAccountId: null,
      initialTransactionId: 'tx-init',
      status: 'ACTIVE',
      chargeColumns: [],
      installments: [
        {
          id: 'inst-1',
          loanId,
          installmentNumber: 1,
          dueDate: '2026-11-10',
          principalAmount: 500000,
          chargesJson: {},
          allocations: [],
        },
      ],
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
    };

    loanRepository.findById.mockResolvedValue(sampleLoan);
    loanRepository.findLoanTransactionRefs.mockResolvedValue([
      { id: 'tx-init', originEntityId: loanId },
      { id: 'tx-adj-1', originEntityId: loanId },
      { id: 'tx-adj-2', originEntityId: loanId },
    ]);
    userCurrencyService.getRateToBase.mockResolvedValue(1);

    const dto = await useCase.getById(userId, loanId, 180);

    expect(loanRepository.findById).toHaveBeenCalledWith(loanId, userId);
    expect(loanRepository.findLoanTransactionRefs).toHaveBeenCalledWith(userId, loanId);
    expect(userCurrencyService.getRateToBase).toHaveBeenCalledWith(userId, 'pyg');
    expect(dto.capitalAdjustmentsCount).toBe(2);
    expect(dto.isNextOverdue).toBe(true);
  });

  it('throws EntityNotFoundException when loan is not found', async () => {
    loanRepository.findById.mockResolvedValue(null);

    await expect(useCase.getById(userId, loanId)).rejects.toThrow(EntityNotFoundException);
    expect(loanRepository.findLoanTransactionRefs).not.toHaveBeenCalled();
  });
});
