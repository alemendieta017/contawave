import {
  CreditCardReadService,
  resolveCardRateToBase,
} from '@/credit-cards/application/services/credit-card-read.service';
import {
  CardLedgerTransactionInput,
  CreditCard,
} from '@/credit-cards/domain/models/credit-card.model';
import { CreditCardRepository } from '@/credit-cards/domain/repositories/credit-card.repository';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('CreditCardReadService', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-10-20T12:00:00.000Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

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

  describe('getCardDetailFromCard, getCardDetail, and getCardsList', () => {
    it('loads card transactions and overrides and returns mapped detail response', async () => {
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
        installmentPlans: [],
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

      const userCurrencyService = {
        getRateToBase: jest.fn().mockResolvedValue(7500),
        getRateMapForUser: jest.fn().mockResolvedValue(new Map([['usd', 7500]])),
      } as unknown as UserCurrencyService;

      const service = new CreditCardReadService(repo, userCurrencyService);
      const detail = await service.getCardDetailFromCard('user-1', card, {
        requestedPeriod: '2026-10',
        rateToBase: 7500,
      });

      expect(detail.selectedCycle.period).toBe('2026-10');
      expect(detail.card.totalDebt).toBe(150);
      expect(detail.card.totalDebtBase).toBe(150 * 7500);
      expect(detail.card.canArchive).toBe(false);
      expect(detail.card.canDelete).toBe(false);
    });

    it('throws EntityNotFoundException in getCardDetail when card does not exist', async () => {
      const repo = createRepoMock([]);
      const userCurrencyService = {
        getRateToBase: jest.fn(),
        getRateMapForUser: jest.fn(),
      } as unknown as UserCurrencyService;

      const service = new CreditCardReadService(repo, userCurrencyService);
      await expect(service.getCardDetail('user-1', 'missing-card')).rejects.toThrow(
        EntityNotFoundException,
      );
    });

    it('splits active and archived cards in getCardsList and applies rateMap', async () => {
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
        getRateToBase: jest.fn().mockResolvedValue(1),
        getRateMapForUser: jest.fn().mockResolvedValue(new Map([['pyg', 1]])),
      } as unknown as UserCurrencyService;

      const service = new CreditCardReadService(repo, userCurrencyService);
      const listRes = await service.getCardsList('user-1', { timezoneOffset: 180 });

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
