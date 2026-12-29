import { PersistedStatementSnapshot } from '@sistema-contable/shared';
import { markClosedCreditCardStatementsForReview } from '@/ledger/application/helpers/credit-card-review-trigger.helper';
import {
  CreditCardReviewPort,
  CreditCardReviewRecord,
} from '@/ledger/application/ports/credit-card-review.port';

describe('markClosedCreditCardStatementsForReview', () => {
  const userId = 'user-1';
  let portMock: jest.Mocked<CreditCardReviewPort>;

  const makeStatement = (
    overrides: Partial<PersistedStatementSnapshot> & {
      id: string;
      statementPeriod: string;
      closingDate: string;
      dueDate: string;
    },
  ): PersistedStatementSnapshot => ({
    nextClosingDate: null,
    nextDueDate: null,
    minimumPayment: null,
    closingCharges: [],
    closingChargesTransactionId: null,
    balanceAdjustmentMeta: null,
    balanceAdjustmentTransactionId: null,
    balanceAdjustmentAmount: 0,
    closedAt: null,
    closedByCatchup: false,
    needsReview: false,
    lastClosedTotal: null,
    ...overrides,
  });

  const makeCard = (overrides: Partial<CreditCardReviewRecord> = {}): CreditCardReviewRecord => ({
    id: 'card-1',
    liabilityAccountId: 'acc-cc-1',
    openingDate: '2026-01-01',
    defaultClosingDay: 15,
    defaultDueDay: 25,
    statements: [
      makeStatement({
        id: 'st-jan',
        statementPeriod: '2026-01',
        closingDate: '2026-01-15',
        dueDate: '2026-01-25',
        closedAt: '2026-01-16T00:00:00Z',
        needsReview: false,
      }),
      makeStatement({
        id: 'st-feb',
        statementPeriod: '2026-02',
        closingDate: '2026-02-15',
        dueDate: '2026-02-25',
        closedAt: '2026-02-16T00:00:00Z',
        needsReview: false,
      }),
      makeStatement({
        id: 'st-mar',
        statementPeriod: '2026-03',
        closingDate: '2026-03-15',
        dueDate: '2026-03-25',
        closedAt: '2026-03-16T00:00:00Z',
        needsReview: true,
      }),
      makeStatement({
        id: 'st-apr',
        statementPeriod: '2026-04',
        closingDate: '2026-04-15',
        dueDate: '2026-04-25',
        closedAt: null,
        needsReview: false,
      }),
    ],
    ...overrides,
  });

  beforeEach(() => {
    portMock = {
      getCycleOverridePeriod: jest.fn(),
      findCardsWithStatementsByLiabilityAccounts: jest.fn(),
      flagStatementsForReview: jest.fn().mockResolvedValue(undefined),
    };
  });

  it('short-circuits with zero port calls when no CREDIT_CARD account is touched', async () => {
    await markClosedCreditCardStatementsForReview(portMock, userId, [
      { account: { id: 'acc-cash', controlType: null }, accountingDate: '2026-02-10' },
      { account: { id: 'acc-loan', controlType: 'LOAN' }, accountingDate: '2026-02-10' },
    ]);

    expect(portMock.findCardsWithStatementsByLiabilityAccounts).not.toHaveBeenCalled();
    expect(portMock.flagStatementsForReview).not.toHaveBeenCalled();
  });

  it('does not flag anything when no closed statements exist', async () => {
    portMock.findCardsWithStatementsByLiabilityAccounts.mockResolvedValue([
      makeCard({
        statements: [
          makeStatement({
            id: 'st-open',
            statementPeriod: '2026-02',
            closingDate: '2026-02-15',
            dueDate: '2026-02-25',
            closedAt: null,
            needsReview: false,
          }),
        ],
      }),
    ]);

    await markClosedCreditCardStatementsForReview(portMock, userId, [
      { account: { id: 'acc-cc-1', controlType: 'CREDIT_CARD' }, accountingDate: '2026-02-10' },
    ]);

    expect(portMock.flagStatementsForReview).not.toHaveBeenCalled();
  });

  it('flags closed statements at or after the affected cycle while skipping earlier, open, and already-flagged statements', async () => {
    portMock.findCardsWithStatementsByLiabilityAccounts.mockResolvedValue([makeCard()]);

    await markClosedCreditCardStatementsForReview(portMock, userId, [
      { account: { id: 'acc-cc-1', controlType: 'CREDIT_CARD' }, accountingDate: '2026-02-10' },
    ]);

    expect(portMock.flagStatementsForReview).toHaveBeenCalledTimes(1);
    expect(portMock.flagStatementsForReview).toHaveBeenCalledWith(['st-feb']);
  });

  it('respects overridePeriod when resolving earliest affected statement period', async () => {
    portMock.findCardsWithStatementsByLiabilityAccounts.mockResolvedValue([makeCard()]);

    await markClosedCreditCardStatementsForReview(portMock, userId, [
      {
        account: { id: 'acc-cc-1', controlType: 'CREDIT_CARD' },
        accountingDate: '2026-02-10',
        overridePeriod: '2026-01',
      },
    ]);

    expect(portMock.flagStatementsForReview).toHaveBeenCalledWith(['st-jan', 'st-feb']);
  });
});
