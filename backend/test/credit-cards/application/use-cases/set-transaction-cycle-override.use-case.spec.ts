import { CloseOrAdjustStatementUseCase } from '@/credit-cards/application/use-cases/close-or-adjust-statement.use-case';
import { CreateCreditCardUseCase } from '@/credit-cards/application/use-cases/create-credit-card.use-case';
import { SetTransactionCycleOverrideUseCase } from '@/credit-cards/application/use-cases/set-transaction-cycle-override.use-case';
import { markClosedCreditCardStatementsForReview } from '@/ledger/application/helpers/credit-card-review-trigger.helper';
import {
  CloseOrAdjustStatementRequestSchema,
  CreateCreditCardRequestSchema,
} from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('SetTransactionCycleOverrideUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('handles cycle overrides (without changing accountingDate) and retroactive needsReview trigger only on closed statements', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const closeUc = new CloseOrAdjustStatementUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.systemAccountService,
      h.userCurrencyService,
      h.creditCardReadService,
    );
    const overrideUc = new SetTransactionCycleOverrideUseCase(
      h.txManager,
      h.creditCardRepository,
      h.creditCardReadService,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Borde',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-09-01',
        openingBalance: 100000,
      }),
    );

    // Add manual purchase on 2026-09-24
    const purchaseTx = await h.systemAccountService.postDoubleEntry(h.userId, {
      accountingDate: '2026-09-24',
      description: 'Compra 24/09',
      debitAccountId: h.expAccId,
      creditAccountId: cardRes.card.liabilityAccountId,
      amountBase: 250000,
      originModule: 'MANUAL',
    });

    // Move to Oct (2026-10)
    const moved = await overrideUc.execute(
      h.userId,
      cardRes.card.id,
      purchaseTx.transaction.id!,
      { targetStatementPeriod: '2026-10' },
      { requestedPeriod: '2026-09' },
    );
    expect(moved.selectedCycle.totalStatement).toBe(100000);
    expect(h.transactions.get(purchaseTx.transaction.id!)?.accountingDate).toBe('2026-09-24');

    // Revert back to Sep (2026-09)
    const reverted = await overrideUc.execute(
      h.userId,
      cardRes.card.id,
      purchaseTx.transaction.id!,
      { targetStatementPeriod: null },
      { requestedPeriod: '2026-09' },
    );
    expect(reverted.selectedCycle.totalStatement).toBe(350000);

    const cardAcc = h.accounts.get(cardRes.card.liabilityAccountId)!;

    // While Oct ('2026-10') is PENDING_CLOSE (not closed), retroactive edit MUST NOT set needsReview
    await markClosedCreditCardStatementsForReview(h.reviewPort, h.userId, [
      {
        account: { id: cardAcc.id!, controlType: cardAcc.controlType },
        accountingDate: '2026-10-15',
      },
    ]);
    expect(Array.from(h.statements.values()).some((s) => s.needsReview)).toBe(false);

    // Close Oct, then trigger retroactive edit on Oct => needsReview becomes true!
    await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-10',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-10-24',
        dueDate: '2026-11-10',
        catchUpOlderPending: false,
      }),
    );

    await markClosedCreditCardStatementsForReview(h.reviewPort, h.userId, [
      {
        account: { id: cardAcc.id!, controlType: cardAcc.controlType },
        accountingDate: '2026-10-15',
      },
    ]);
    const octSt = Array.from(h.statements.values()).find((s) => s.statementPeriod === '2026-10');
    expect(octSt?.needsReview).toBe(true);
  });
});
