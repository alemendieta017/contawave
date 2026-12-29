import { getAccountCapabilities } from '@sistema-contable/shared';
import { GetAccountsSummaryUseCase } from '@/accounts/application/use-cases/get-accounts-summary.use-case';
import {
  AccountsSummaryQueryPort,
  SummaryAccountRow,
} from '@/accounts/application/ports/accounts-summary-query.port';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('GetAccountsSummaryUseCase', () => {
  const userId = 'user-1';
  let txManagerMock: { runInTransaction: jest.Mock };
  let summaryQueryMock: jest.Mocked<AccountsSummaryQueryPort>;
  let userCurrencyMock: { getRateMapForUser: jest.Mock };
  let useCase: GetAccountsSummaryUseCase;

  const makeRow = (overrides: Partial<SummaryAccountRow>): SummaryAccountRow => ({
    id: 'acc-1',
    name: 'Account',
    type: 'ASSET',
    currencyId: 'cur-pyg',
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    parentId: null,
    status: 'ACTIVE',
    isCashOrBank: false,
    systemRole: null,
    isControlAccount: false,
    controlType: null,
    ...overrides,
  });

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    summaryQueryMock = {
      listAccountsWithDetails: jest.fn(),
      getSummaryCalculationInputs: jest.fn(),
      getAccountEntrySums: jest.fn(),
      createBalanceTransaction: jest.fn(),
    };

    userCurrencyMock = {
      getRateMapForUser: jest.fn(),
    };

    useCase = new GetAccountsSummaryUseCase(
      txManagerMock as unknown as TransactionManager,
      summaryQueryMock,
      userCurrencyMock as unknown as UserCurrencyService,
    );
  });

  it('computes netWorth, totalAssets, totalLiabilities, and enriched account summaries under READ UNCOMMITTED', async () => {
    const accounts: SummaryAccountRow[] = [
      makeRow({ id: 'acc-cash', name: 'Banco', type: 'ASSET', isCashOrBank: true }),
      makeRow({
        id: 'acc-usd',
        name: 'Caja USD',
        type: 'ASSET',
        currencyId: 'cur-usd',
        currencyCode: 'USD',
        currencySymbol: '$',
        decimalPlaces: 2,
      }),
      makeRow({
        id: 'acc-cc',
        name: 'Visa',
        type: 'LIABILITY',
        isControlAccount: true,
        controlType: 'CREDIT_CARD',
      }),
      makeRow({
        id: 'acc-loan',
        name: 'Préstamo',
        type: 'LIABILITY',
        isControlAccount: true,
        controlType: 'LOAN',
      }),
      makeRow({ id: 'acc-eq', name: 'Capital', type: 'EQUITY', systemRole: 'CAPITAL' }),
      makeRow({ id: 'acc-exp', name: 'Gastos', type: 'EXPENSE' }),
    ];

    summaryQueryMock.getSummaryCalculationInputs.mockResolvedValue({
      accounts,
      loanIdByLiabilityAccountId: new Map([['acc-loan', 'loan-1']]),
      creditCardIdByLiabilityAccountId: new Map([['acc-cc', 'cc-1']]),
      baseBalances: new Map([
        ['acc-cash', 1000],
        ['acc-cc', 200],
        ['acc-eq', 5000],
      ]),
      incrementalSums: {
        'acc-cash': { DEBIT: 500.25, CREDIT: 100.125 },
        'acc-cc': { DEBIT: 50, CREDIT: 300 },
        'acc-exp': { DEBIT: 120, CREDIT: 20 },
      },
    });

    userCurrencyMock.getRateMapForUser.mockResolvedValue(
      new Map([
        ['cur-pyg', 1],
        ['cur-usd', 7500],
      ]),
    );

    const result = await useCase.execute(userId);

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'READ UNCOMMITTED',
    });
    expect(result.totalAssets).toBe(1400.125);
    expect(result.totalLiabilities).toBe(450);
    expect(result.netWorth).toBe(950.125);

    const usdSummary = result.accounts.find((a) => a.id === 'acc-usd')!;
    expect(usdSummary.balance).toBe(0);
    expect(usdSummary.rateToBase).toBe(7500);

    const ccSummary = result.accounts.find((a) => a.id === 'acc-cc')!;
    expect(ccSummary.balance).toBe(450);
    expect(ccSummary.linkedCreditCardId).toBe('cc-1');
    expect(ccSummary.linkedLoanId).toBeNull();
    expect(ccSummary.capabilities).toEqual(getAccountCapabilities(ccSummary));

    const loanSummary = result.accounts.find((a) => a.id === 'acc-loan')!;
    expect(loanSummary.linkedLoanId).toBe('loan-1');

    const eqSummary = result.accounts.find((a) => a.id === 'acc-eq')!;
    expect(eqSummary.balance).toBe(5000);

    const expSummary = result.accounts.find((a) => a.id === 'acc-exp')!;
    expect(expSummary.balance).toBe(100);
  });

  it('defaults rateToBase to 1 when currencyId is absent from user rate map', async () => {
    summaryQueryMock.getSummaryCalculationInputs.mockResolvedValue({
      accounts: [makeRow({ id: 'acc-x', currencyId: 'cur-unknown' })],
      loanIdByLiabilityAccountId: new Map(),
      creditCardIdByLiabilityAccountId: new Map(),
      baseBalances: new Map(),
      incrementalSums: {},
    });
    userCurrencyMock.getRateMapForUser.mockResolvedValue(new Map());

    const result = await useCase.execute(userId);

    expect(result.accounts[0].rateToBase).toBe(1);
    expect(result.accounts[0].balance).toBe(0);
    expect(result.netWorth).toBe(0);
  });
});
