import {
  buildCreditCardDetail,
  buildCreditCardDetailFromCard,
  buildCreditCardsList,
  buildPersistedSnapshots,
  buildRawPlans,
  resolveCardRateToBase,
} from '@/credit-cards/application/credit-card-mapper';
import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallmentPlan,
  CreditCardStatement,
} from '@/credit-cards/domain/credit-card.model';
import { CreditCardRepository } from '@/credit-cards/domain/repositories/credit-card.repository';
import { UserCurrencyService } from '@/currencies/application/user-currency.service';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('credit-card-mapper', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-10-20T12:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('resolveCardRateToBase', () => {
    it('prefers explicit positive rateToBase, then userCurrencyService, then card currency fallback', async () => {
      const userCurrencyService = {
        getRateToBase: jest.fn().mockResolvedValue(7450),
      } as unknown as UserCurrencyService;

      expect(
        await resolveCardRateToBase(
          { currencyId: 'usd', currency: { rateToBase: 7300 } },
          'user-1',
          { rateToBase: 7500, userCurrencyService },
        ),
      ).toBe(7500);

      expect(
        await resolveCardRateToBase(
          { currencyId: 'usd', currency: { rateToBase: 7300 } },
          'user-1',
          { rateToBase: 0, userCurrencyService },
        ),
      ).toBe(7450);

      expect(
        await resolveCardRateToBase(
          { currencyId: 'usd', currency: { rateToBase: 7300 } },
          'user-1',
        ),
      ).toBe(7300);

      expect(
        await resolveCardRateToBase({ currencyId: 'usd', currency: { rateToBase: -5 } }, 'user-1'),
      ).toBe(1);
    });
  });

  describe('buildPersistedSnapshots', () => {
    it('computes net balanceAdjustmentAmount from CREDIT minus DEBIT entries on liability account', () => {
      const statements: CreditCardStatement[] = [
        {
          id: 'st-1',
          creditCardId: 'cc-1',
          statementPeriod: '2026-09',
          closingDate: '2026-09-24',
          dueDate: '2026-10-10',
          nextClosingDate: '2026-10-24',
          nextDueDate: '2026-11-10',
          minimumPayment: 50.25,
          closingChargesJson: [
            { id: 'chg-1', concept: 'Cargo', expenseAccountId: 'exp-1', amount: 10 },
          ],
          closingChargesTransactionId: 'tx-chg',
          balanceAdjustmentMetaJson: {
            bankTotal: 505,
            calculatedTotal: 500,
            delta: 5,
            counterpartType: 'CATEGORY',
            counterpartAccountId: 'exp-1',
          },
          balanceAdjustmentTransactionId: 'tx-adj',
          closedAt: new Date('2026-09-25T10:00:00.000Z'),
          closedByCatchup: true,
          needsReview: false,
          lastClosedTotal: 500,
        },
        {
          id: 'st-2',
          creditCardId: 'cc-1',
          statementPeriod: '2026-10',
          closingDate: '2026-10-24',
          dueDate: '2026-11-10',
          nextClosingDate: null,
          nextDueDate: null,
          minimumPayment: null,
          closingChargesJson: [],
          closingChargesTransactionId: null,
          balanceAdjustmentMetaJson: null,
          balanceAdjustmentTransactionId: null,
          closedAt: null,
          closedByCatchup: false,
          needsReview: false,
          lastClosedTotal: null,
        },
      ];

      const txMap = new Map<string, CardLedgerTransactionInput>([
        [
          'tx-adj',
          {
            id: 'tx-adj',
            accountingDate: '2026-09-25',
            description: 'Ajuste',
            entries: [
              { accountId: 'liab-1', entryType: 'CREDIT', amount: 12.345 },
              { accountId: 'liab-1', entryType: 'DEBIT', amount: 2.345 },
              { accountId: 'other', entryType: 'DEBIT', amount: 999 },
            ],
          },
        ],
      ]);

      const snapshots = buildPersistedSnapshots(statements, txMap, 'liab-1', 2);
      expect(snapshots[0]).toEqual(
        expect.objectContaining({
          balanceAdjustmentAmount: 10,
          minimumPayment: 50.25,
          closedAt: '2026-09-25T10:00:00.000Z',
          closedByCatchup: true,
          lastClosedTotal: 500,
        }),
      );
      expect(snapshots[1]).toEqual(
        expect.objectContaining({
          balanceAdjustmentAmount: 0,
          minimumPayment: null,
          closedAt: null,
          lastClosedTotal: null,
        }),
      );
    });
  });

  describe('buildRawPlans', () => {
    it('sorts plans by purchaseDate descending, sorts installments, and extracts decayFee metadata', () => {
      const plans: CreditCardInstallmentPlan[] = [
        {
          id: 'plan-old',
          creditCardId: 'cc-1',
          purchaseTransactionId: 'tx-p1',
          description: 'Plan Viejo',
          categoryAccountId: 'exp-1',
          categoryAccountName: 'Tech',
          interestExpenseAccountId: null,
          purchaseDate: '2026-09-01',
          totalCapital: 300,
          startInstallmentNumber: 1,
          installmentsCount: 2,
          withInterest: false,
          isPreexisting: false,
          status: 'DECAYED',
          terminatedAtDate: '2026-10-05',
          terminatedStatementPeriod: '2026-10',
          acceleratedCapitalAmount: 150,
          refundedBilledCapital: null,
          decayFeeTransactionId: 'tx-fee',
          refundTransactionId: null,
          terminationSnapshotJson: {
            affectedInstallments: [{ id: 'i2', installmentNumber: 2, previousStatus: 'SCHEDULED' }],
          },
          installments: [
            {
              id: 'i2',
              planId: 'plan-old',
              installmentNumber: 2,
              targetStatementPeriod: '2026-10',
              principalAmount: 150,
              interestAmount: 0,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'ACCELERATED',
            },
            {
              id: 'i1',
              planId: 'plan-old',
              installmentNumber: 1,
              targetStatementPeriod: '2026-09',
              principalAmount: 150,
              interestAmount: 0,
              interestTransactionId: null,
              absorbedByCatchup: false,
              status: 'SCHEDULED',
            },
          ],
          createdAt: new Date('2026-09-01T10:00:00.000Z'),
        },
        {
          id: 'plan-new',
          creditCardId: 'cc-1',
          purchaseTransactionId: 'tx-p2',
          description: 'Plan Nuevo',
          categoryAccountId: 'exp-1',
          interestExpenseAccountId: null,
          purchaseDate: '2026-10-01',
          totalCapital: 400,
          startInstallmentNumber: 1,
          installmentsCount: 2,
          withInterest: false,
          isPreexisting: true,
          status: 'ACTIVE',
          terminatedAtDate: null,
          terminatedStatementPeriod: null,
          acceleratedCapitalAmount: null,
          refundedBilledCapital: null,
          decayFeeTransactionId: null,
          refundTransactionId: null,
          terminationSnapshotJson: null,
          installments: [],
        },
      ];

      const txMap = new Map<string, CardLedgerTransactionInput>([
        [
          'tx-fee',
          {
            id: 'tx-fee',
            accountingDate: '2026-10-05',
            description: 'Penalidad',
            entries: [
              { accountId: 'liab-1', entryType: 'CREDIT', amount: 25 },
              {
                accountId: 'exp-fee',
                entryType: 'DEBIT',
                amount: 25,
                account: { name: 'Cargos Cancelación', isCashOrBank: false },
              },
            ],
          },
        ],
      ]);

      const { rawPlans } = buildRawPlans(plans, txMap, 'liab-1', 2);

      expect(rawPlans.map((p) => p.id)).toEqual(['plan-new', 'plan-old']);
      expect(rawPlans[0].categoryAccountName).toBe('Categoría');
      expect(rawPlans[0].canUndoTermination).toBe(false);

      expect(rawPlans[1].installments.map((i) => i.installmentNumber)).toEqual([1, 2]);
      expect(rawPlans[1].decayFeeAmount).toBe(25);
      expect(rawPlans[1].decayFeeAccountId).toBe('exp-fee');
      expect(rawPlans[1].decayFeeAccountName).toBe('Cargos Cancelación');
      expect(rawPlans[1].canUndoTermination).toBe(true);
    });
  });

  describe('buildCreditCardDetailFromCard, buildCreditCardDetail, and buildCreditCardsList', () => {
    const createRepoMock = (
      cards: CreditCard[],
      transactionsByCard: Record<string, CardLedgerTransactionInput[]> = {},
      overrides: Map<string, string> = new Map(),
    ): jest.Mocked<CreditCardRepository> =>
      ({
        findById: jest.fn(async (id: string) => cards.find((c) => c.id === id) ?? null),
        findByUser: jest.fn(async () => cards),
        loadCardTransactions: jest.fn(
          async (_uid: string, liabId: string) => transactionsByCard[liabId] ?? [],
        ),
        loadCycleOverridesForCard: jest.fn(async () => overrides),
      }) as unknown as jest.Mocked<CreditCardRepository>;

    it('builds detail response with cycle overrides, future installments, canArchive=false, canDelete=false', async () => {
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
        statements: [],
        installmentPlans: [
          {
            id: 'plan-1',
            creditCardId: 'cc-1',
            purchaseTransactionId: 'tx-plan',
            description: 'Compra cuotas',
            categoryAccountId: 'exp-1',
            categoryAccountName: 'Tech',
            interestExpenseAccountId: null,
            purchaseDate: '2026-10-02',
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
                targetStatementPeriod: '2026-10',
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
                targetStatementPeriod: '2026-11',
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
                targetStatementPeriod: '2026-12',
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

      const repo = createRepoMock(
        [card],
        {
          'liab-1': [
            {
              id: 'tx-1',
              accountingDate: '2026-09-24',
              description: 'Compra movida a octubre',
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
          ],
        },
        new Map([['tx-1', '2026-10']]),
      );

      const detail = await buildCreditCardDetailFromCard(repo, 'user-1', card, {
        requestedPeriod: '2026-10',
        rateToBase: 7500,
      });

      expect(detail.selectedCycle.period).toBe('2026-10');
      expect(detail.card.totalDebt).toBe(450);
      expect(detail.card.totalDebtBase).toBe(450 * 7500);
      expect(detail.card.futureInstallments).toBe(200);
      expect(detail.card.availableCredit).toBe(550);
      expect(detail.card.utilizationPct).toBe(45);
      expect(detail.card.canArchive).toBe(false);
      expect(detail.card.canDelete).toBe(false);
      expect(detail.installmentPlans[0].billedInstallmentsCount).toBe(1);
      expect(detail.installmentPlans[0].remainingInstallmentsCount).toBe(3);
      expect(detail.installmentPlans[0].futureCapital).toBe(200);
    });

    it('throws EntityNotFoundException in buildCreditCardDetail when card does not exist', async () => {
      const repo = createRepoMock([]);
      await expect(buildCreditCardDetail(repo, 'user-1', 'missing-card')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('splits active and archived cards in buildCreditCardsList and applies rateMap', async () => {
      const activeCard: CreditCard = {
        id: 'cc-active',
        userId: 'user-1',
        name: 'Visa Activa',
        currencyId: 'pyg',
        liabilityAccountId: 'liab-a',
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 5000000,
        openingDate: '2026-10-01',
        openingTransactionId: null,
        status: 'ACTIVE',
        currency: { id: 'pyg', code: 'PYG', symbol: '₲', decimalPlaces: 0, rateToBase: 1 },
        statements: [],
        installmentPlans: [],
      };
      const archivedCard: CreditCard = {
        ...activeCard,
        id: 'cc-arch',
        name: 'Visa Archivada',
        liabilityAccountId: 'liab-b',
        status: 'INACTIVE',
      };

      const repo = createRepoMock([activeCard, archivedCard], {
        'liab-a': [
          {
            id: 'tx-a',
            accountingDate: '2026-10-05',
            description: 'Compra',
            entries: [
              { accountId: 'liab-a', entryType: 'CREDIT', amount: 250000 },
              {
                accountId: 'exp-1',
                entryType: 'DEBIT',
                amount: 250000,
                account: { name: 'Super', isCashOrBank: false },
              },
            ],
          },
        ],
      });

      const userCurrencyService = {
        getRateMapForUser: jest.fn().mockResolvedValue(new Map([['pyg', 1]])),
      } as unknown as UserCurrencyService;

      const listRes = await buildCreditCardsList(repo, 'user-1', {
        timezoneOffset: 180,
        userCurrencyService,
      });

      expect(userCurrencyService.getRateMapForUser).toHaveBeenCalledWith('user-1');
      expect(listRes.cards).toHaveLength(1);
      expect(listRes.cards[0].id).toBe('cc-active');
      expect(listRes.cards[0].canArchive).toBe(false);
      expect(listRes.cards[0].canDelete).toBe(false);
      expect(listRes.archivedCards).toHaveLength(1);
      expect(listRes.archivedCards[0].canArchive).toBe(true);
      expect(listRes.archivedCards[0].canDelete).toBe(true);
      expect(listRes.kpis.totalDebtBase).toBe(250000);
      expect(listRes.kpis.archivedCardsCount).toBe(1);
    });
  });
});
