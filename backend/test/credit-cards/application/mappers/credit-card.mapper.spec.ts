import {
  mapCreditCardStateToDetailResponse,
  mapCreditCardsListResponse,
  mapInstallmentPlansToDto,
} from '@/credit-cards/application/mappers/credit-card.mapper';
import { computeCreditCardState } from '@/credit-cards/domain/calculators/credit-card-statement-calculator';
import {
  CardLedgerTransactionInput,
  CreditCard,
} from '@/credit-cards/domain/models/credit-card.model';

describe('credit-card.mapper', () => {
  it('maps computed credit card state to detail response with locked installments and DTO counts', () => {
    const card: CreditCard = {
      id: 'cc-1',
      userId: 'user-1',
      name: 'Visa USD',
      currencyId: 'usd',
      liabilityAccountId: 'liab-1',
      defaultClosingDay: 24,
      defaultDueDay: 10,
      creditLimit: 1000,
      openingDate: '2026-09-01',
      openingTransactionId: 'tx-open',
      status: 'ACTIVE',
      currency: { id: 'usd', code: 'USD', symbol: '$', decimalPlaces: 2, rateToBase: 7500 },
      liabilityAccount: { id: 'liab-1', name: 'Visa USD', status: 'ACTIVE' },
      statements: [
        {
          id: 'st-sep',
          creditCardId: 'cc-1',
          statementPeriod: '2026-09',
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          nextClosingDate: null,
          nextDueDate: null,
          minimumPayment: null,
          closingChargesJson: [],
          closingChargesTransactionId: null,
          balanceAdjustmentMetaJson: null,
          balanceAdjustmentTransactionId: null,
          closedAt: new Date('2026-09-25T10:00:00.000Z'),
          closedByCatchup: false,
          needsReview: false,
          lastClosedTotal: 0,
        },
      ],
      installmentPlans: [
        {
          id: 'plan-1',
          creditCardId: 'cc-1',
          purchaseTransactionId: 'tx-plan',
          description: 'Compra cuotas',
          categoryAccountId: 'exp-1',
          categoryAccountName: 'Tech',
          interestExpenseAccountId: null,
          purchaseDate: '2026-09-10',
          totalCapital: 300,
          startInstallmentNumber: 1,
          installmentsCount: 3,
          withInterest: false,
          isPreexisting: false,
          status: 'ACTIVE',
          terminatedAtDate: null,
          terminatedStatementPeriod: null,
          acceleratedCapitalAmount: null,
          refundedBilledCapital: null,
          decayFeeTransactionId: null,
          refundTransactionId: null,
          terminationSnapshotJson: null,
          installments: [
            {
              id: 'i1',
              planId: 'plan-1',
              installmentNumber: 1,
              targetStatementPeriod: '2026-09',
              principalAmount: 100,
              interestAmount: 0,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
            {
              id: 'i2',
              planId: 'plan-1',
              installmentNumber: 2,
              targetStatementPeriod: '2026-10',
              principalAmount: 100,
              interestAmount: 0,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
            {
              id: 'i3',
              planId: 'plan-1',
              installmentNumber: 3,
              targetStatementPeriod: '2026-11',
              principalAmount: 100,
              interestAmount: 0,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
          ],
        },
      ],
    };

    const transactions: CardLedgerTransactionInput[] = [
      {
        id: 'tx-1',
        accountingDate: '2026-10-02',
        description: 'Supermercado',
        entries: [
          { accountId: 'liab-1', entryType: 'CREDIT', amount: 150 },
          {
            accountId: 'exp-1',
            entryType: 'DEBIT',
            amount: 150,
            account: { name: 'Comercio', isCashOrBank: false },
          },
        ],
      },
    ];

    const state = computeCreditCardState({
      card,
      transactions,
      cycleOverridesMap: new Map(),
      todayIso: '2026-10-20',
      rateToBase: 7500,
      nowIso: '2026-10-20T12:00:00.000Z',
      requestedPeriod: '2026-10',
    });

    const detail = mapCreditCardStateToDetailResponse(state);

    expect(detail.card.id).toBe('cc-1');
    expect(detail.card.createdAt).toBe('2026-10-20T12:00:00.000Z');
    expect(detail.card.totalDebt).toBe(450);
    expect(detail.card.totalDebtBase).toBe(450 * 7500);
    expect(detail.cycles.every((c) => !('movements' in c))).toBe(true);
    expect(detail.selectedCycle.period).toBe('2026-10');
    expect(detail.installmentPlans[0].billedInstallmentsCount).toBe(2);
    expect(detail.installmentPlans[0].remainingInstallmentsCount).toBe(2);
    expect(detail.installmentPlans[0].futureCapital).toBe(100);
    expect(detail.installmentPlans[0].installments[0].isLocked).toBe(true);
    expect(detail.installmentPlans[0].installments[1].isLocked).toBe(false);

    const mappedPlans = mapInstallmentPlansToDto({
      cardId: card.id,
      rawPlans: state.rawPlans,
      activeStatementPeriod: '2026-10',
      closedPeriods: state.closedPeriods,
      decimalPlaces: 2,
    });
    expect(mappedPlans).toHaveLength(1);

    const listResponse = mapCreditCardsListResponse([detail.card], [], '2026-10-20');
    expect(listResponse.cards).toHaveLength(1);
    expect(listResponse.archivedCards).toHaveLength(0);
    expect(listResponse.kpis.totalDebtBase).toBe(450 * 7500);
  });
});
