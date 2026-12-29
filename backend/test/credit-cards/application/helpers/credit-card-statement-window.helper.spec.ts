import {
  buildCardPersistedSnapshots,
  markClosedStatementForReviewOnDate,
  resolvePeriodForCardDate,
} from '@/credit-cards/application/helpers/credit-card-statement-window.helper';
import { CreditCard, CreditCardStatement } from '@/credit-cards/domain/models/credit-card.model';
import { CreditCardRepository } from '@/credit-cards/domain/repositories/credit-card.repository';

describe('credit-card-statement-window.helper', () => {
  const buildCard = (statements: CreditCardStatement[] = []): CreditCard =>
    ({
      id: 'card-1',
      openingDate: '2026-01-01',
      defaultClosingDay: 15,
      defaultDueDay: 25,
      statements,
    }) as unknown as CreditCard;

  it('maps persisted statements into snapshots with defaults', () => {
    const snapshots = buildCardPersistedSnapshots([
      {
        id: 'st-1',
        statementPeriod: '2026-01',
        closingDate: '2026-01-15',
        dueDate: '2026-01-25',
        nextClosingDate: null,
        nextDueDate: null,
        minimumPayment: 50000,
        closingChargesJson: [],
        closingChargesTransactionId: null,
        balanceAdjustmentMetaJson: null,
        balanceAdjustmentTransactionId: null,
        closedAt: new Date('2026-01-16T00:00:00.000Z'),
        closedByCatchup: false,
        needsReview: false,
        lastClosedTotal: 100000,
      } as unknown as CreditCardStatement,
    ]);

    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].statementPeriod).toBe('2026-01');
    expect(snapshots[0].minimumPayment).toBe(50000);
    expect(snapshots[0].lastClosedTotal).toBe(100000);
    expect(snapshots[0].balanceAdjustmentAmount).toBe(0);
    expect(snapshots[0].closedAt).toBe('2026-01-16T00:00:00.000Z');
  });

  it('resolves period for a card movement date', () => {
    const card = buildCard();
    const period = resolvePeriodForCardDate(card, '2026-02-10', '2026-02-20');
    expect(period).toBe('2026-02');
  });

  it('marks closed statement for review when a movement lands in its period', async () => {
    const st = {
      id: 'st-2',
      statementPeriod: '2026-02',
      closingDate: '2026-02-15',
      dueDate: '2026-02-25',
      nextClosingDate: null,
      nextDueDate: null,
      minimumPayment: null,
      closingChargesJson: [],
      closingChargesTransactionId: null,
      balanceAdjustmentMetaJson: null,
      balanceAdjustmentTransactionId: null,
      closedAt: new Date('2026-02-16T00:00:00.000Z'),
      closedByCatchup: false,
      needsReview: false,
      lastClosedTotal: 250000,
    } as unknown as CreditCardStatement;

    const repo = {
      saveStatement: jest.fn().mockResolvedValue(st),
    } as unknown as jest.Mocked<CreditCardRepository>;

    const targetPeriod = await markClosedStatementForReviewOnDate(
      repo,
      buildCard([st]),
      '2026-02-10',
      '2026-02-20',
    );

    expect(targetPeriod).toBe('2026-02');
    expect(st.needsReview).toBe(true);
    expect(repo.saveStatement).toHaveBeenCalledWith(st);
  });
});
