import { CreateCreditCardUseCase } from '@/credit-cards/application/create-credit-card.use-case';
import { GetCreditCardsUseCase } from '@/credit-cards/application/get-credit-cards.use-case';
import { ToggleArchiveCreditCardUseCase } from '@/credit-cards/application/toggle-archive-credit-card.use-case';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';
import { CreateCreditCardRequestSchema } from '@sistema-contable/shared';
import { createInMemoryCardHarness } from '../helpers/credit-card-harness';

describe('GetCreditCardsUseCase', () => {
  beforeEach(() => {
    jest
      .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
      .setSystemTime(new Date('2026-12-20T12:00:00Z'));
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('lists active and archived cards separately with portfolio KPIs and fetches card detail by ID', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.currencyRepository,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const archiveUc = new ToggleArchiveCreditCardUseCase(
      h.txManager,
      h.creditCardRepository,
      h.accountRepository,
      h.userCurrencyService,
    );
    const getUc = new GetCreditCardsUseCase(
      h.txManager,
      h.creditCardRepository,
      h.userCurrencyService,
    );

    const card1 = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Activa',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 5000000,
        openingMode: 'EXISTING',
        openingBalance: 1000000,
      }),
    );

    const card2 = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Archivada',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );
    await archiveUc.archive(h.userId, card2.card.id);

    const listRes = await getUc.list(h.userId);
    expect(listRes.cards).toHaveLength(1);
    expect(listRes.cards[0].id).toBe(card1.card.id);
    expect(listRes.archivedCards).toHaveLength(1);
    expect(listRes.archivedCards[0].id).toBe(card2.card.id);
    expect(listRes.kpis.totalDebtBase).toBe(1000000);
    expect(listRes.kpis.archivedCardsCount).toBe(1);

    const detail = await getUc.getById(h.userId, card1.card.id);
    expect(detail.card.id).toBe(card1.card.id);
    expect(detail.card.totalDebt).toBe(1000000);
  });

  it('throws EntityNotFoundException for unknown card ID', async () => {
    const h = createInMemoryCardHarness();
    const getUc = new GetCreditCardsUseCase(
      h.txManager,
      h.creditCardRepository,
      h.userCurrencyService,
    );

    await expect(getUc.getById(h.userId, '00000000-0000-4000-8000-000000000000')).rejects.toThrow(
      EntityNotFoundException,
    );
  });
});
