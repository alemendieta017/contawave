import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { LoanCashFlowAdapter } from '@/loans/application/adapters/loan-cash-flow.adapter';
import { LoanInstallmentWithParent } from '@/loans/domain/models/loan.model';
import { LoanRepository } from '@/loans/domain/repositories/loan.repository';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CUR_USD_ID = '33333333-3333-4333-8333-333333333333';
const ACC_INTEREST_ID = '66666666-6666-4666-8666-666666666666';
const ACC_INSURANCE_ID = '77777777-7777-4777-8777-777777777777';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COL_INT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COL_SEG_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const INST_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ALLOC_1_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';
const TX_PAY_ID = '34343434-3434-4343-8343-343434343434';

describe('LoanCashFlowAdapter', () => {
  it('projects pending principal to liabilityAccountId (Q4) and pending charges grouped by expenseAccountId', async () => {
    const sampleInstallments: LoanInstallmentWithParent[] = [
      {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-12-10',
        principalAmount: 1000, // USD
        chargesJson: { [COL_INT_ID]: 100, [COL_SEG_ID]: 20 },
        allocations: [
          {
            id: ALLOC_1_ID,
            installmentId: INST_1_ID,
            transactionId: TX_PAY_ID,
            principalJournalEntryId: null,
            allocatedPrincipal: 400, // pendingPrincipal = 600 USD
            allocatedChargesJson: { [COL_INT_ID]: 100 }, // pendingInterest = 0, pendingSeg = 20 USD
            extraChargesJson: [],
            principalAdjustmentsJson: [],
            paidAt: '2026-12-01',
          },
        ],
        loan: {
          id: LOAN_ID,
          userId: USER_ID,
          name: 'Préstamo Auto Itaú',
          currencyId: CUR_USD_ID,
          currency: {
            id: CUR_USD_ID,
            code: 'USD',
            symbol: 'u$s',
            decimalPlaces: 2,
            rateToBase: 7000,
          },
          initialPrincipal: 1000,
          annualRate: 12,
          openingDate: '2026-11-01',
          startInstallmentNumber: 1,
          totalInstallmentsCount: 1,
          liabilityAccountId: ACC_LIABILITY_ID,
          defaultPaymentAccountId: null,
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
            {
              id: COL_SEG_ID,
              loanId: LOAN_ID,
              name: 'Seguros',
              expenseAccountId: ACC_INSURANCE_ID,
              isActive: true,
              sortOrder: 1,
            },
          ],
          installments: [],
          createdAt: new Date(),
        },
      },
    ];

    const loanRepository = {
      findActiveCashFlowInstallments: jest.fn().mockResolvedValue(sampleInstallments),
    } as unknown as jest.Mocked<LoanRepository>;

    const userCurrencyService = {
      getRateMapForUser: jest.fn().mockResolvedValue(new Map([[CUR_USD_ID, 7000]])),
    } as unknown as UserCurrencyService;

    const adapter = new LoanCashFlowAdapter(loanRepository, userCurrencyService);
    const items = await adapter.getScheduledCashFlowItems(USER_ID, '2026-12-01', '2026-12-31');

    expect(loanRepository.findActiveCashFlowInstallments).toHaveBeenCalledWith(
      USER_ID,
      '2026-12-01',
      '2026-12-31',
    );
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual(
      expect.objectContaining({
        dueDate: '2026-12-10',
        periodName: '2026-12',
        amount: 4200000, // 600 USD * 7000
        direction: 'OUTFLOW',
        categoryAccountId: ACC_LIABILITY_ID,
        controlAccountId: ACC_LIABILITY_ID,
        sourceType: 'LOAN',
        sourceId: INST_1_ID,
        loanId: LOAN_ID,
      }),
    );
    expect(items[1]).toEqual(
      expect.objectContaining({
        dueDate: '2026-12-10',
        periodName: '2026-12',
        amount: 140000, // 20 USD * 7000
        direction: 'OUTFLOW',
        categoryAccountId: ACC_INSURANCE_ID,
        sourceType: 'LOAN',
        sourceId: INST_1_ID,
        loanId: LOAN_ID,
      }),
    );
  });
});
