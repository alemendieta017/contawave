import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import {
  CloseOrAdjustStatementRequestSchema,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
  DecayInstallmentPlanRequestSchema,
  RefundInstallmentPlanRequestSchema,
  UpsertCreditCardPaymentPlanRequestSchema,
} from '@sistema-contable/shared';
import { CreditCardTransactionCycleOverrideEntity } from '../../infrastructure/database/entities/credit-card-transaction-cycle-override.entity';
import { CreditCardPaymentPlanEntity } from '../../infrastructure/database/entities/credit-card-payment-plan.entity';
import { BudgetEntity } from '../../infrastructure/database/entities/budget.entity';
import { PeriodEntity } from '../../infrastructure/database/entities/period.entity';
import { CreateCreditCardUseCase } from './create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from './create-installment-plan.use-case';
import { DeleteCreditCardUseCase } from './delete-credit-card.use-case';
import { DeleteInstallmentPlanUseCase } from './delete-installment-plan.use-case';
import { RecordCreditCardPaymentUseCase } from './record-credit-card-payment.use-case';
import { RecordCreditCardRefundUseCase } from './record-credit-card-refund.use-case';
import { ToggleArchiveCreditCardUseCase } from './toggle-archive-credit-card.use-case';
import { UpdateCreditCardUseCase } from './update-credit-card.use-case';
import { SetTransactionCycleOverrideUseCase } from './set-transaction-cycle-override.use-case';
import { CloseOrAdjustStatementUseCase } from './close-or-adjust-statement.use-case';
import { DecayInstallmentPlanUseCase } from './decay-installment-plan.use-case';
import { RefundInstallmentPlanUseCase } from './refund-installment-plan.use-case';
import { UndoInstallmentPlanTerminationUseCase } from './undo-installment-plan-termination.use-case';
import { GetCreditCardPaymentPlanUseCase } from './get-credit-card-payment-plan.use-case';
import { UpsertCreditCardPaymentPlanUseCase } from './upsert-credit-card-payment-plan.use-case';
import { CreditCardCashFlowAdapter } from './credit-card-cash-flow.adapter';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { markClosedCreditCardStatementsForReview } from '../ledger/credit-card-review-trigger';

function createInMemoryCardHarness() {
  const userId = '11111111-1111-4111-8111-111111111111';
  const pygId = '22222222-2222-4222-8222-222222222222';
  const bankAccId = '33333333-3333-4333-8333-333333333333';
  const expAccId = '44444444-4444-4444-8444-444444444444';
  const intExpAccId = '55555555-5555-4555-8555-555555555555';
  const capitalAccId = '66666666-6666-4666-8666-666666666666';

  const currencies = new Map<string, CurrencyEntity>([
    [
      pygId,
      {
        id: pygId,
        code: 'PYG',
        name: 'Guaraní',
        symbol: '₲',
        rateToBase: 1,
        isBase: true,
        decimalPlaces: 0,
      } as CurrencyEntity,
    ],
  ]);

  const accounts = new Map<string, AccountEntity>([
    [
      bankAccId,
      {
        id: bankAccId,
        userId,
        name: 'Banco Itaú',
        type: 'ASSET',
        currencyId: pygId,
        currency: currencies.get(pygId),
        status: 'ACTIVE',
        isCashOrBank: true,
        isControlAccount: false,
        controlType: null,
        systemRole: null,
      } as AccountEntity,
    ],
    [
      expAccId,
      {
        id: expAccId,
        userId,
        name: 'Electrodomésticos',
        type: 'EXPENSE',
        currencyId: pygId,
        currency: currencies.get(pygId),
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        controlType: null,
        systemRole: null,
      } as AccountEntity,
    ],
    [
      intExpAccId,
      {
        id: intExpAccId,
        userId,
        name: 'Intereses y Cargos Financieros',
        type: 'EXPENSE',
        currencyId: pygId,
        currency: currencies.get(pygId),
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        controlType: null,
        systemRole: null,
      } as AccountEntity,
    ],
    [
      capitalAccId,
      {
        id: capitalAccId,
        userId,
        name: 'Capital',
        type: 'EQUITY',
        currencyId: pygId,
        currency: currencies.get(pygId),
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        controlType: null,
        systemRole: 'CAPITAL',
      } as AccountEntity,
    ],
  ]);

  const cards = new Map<string, CreditCardEntity>();
  const statements = new Map<string, CreditCardStatementEntity>();
  const plans = new Map<string, CreditCardInstallmentPlanEntity>();
  const installments = new Map<string, CreditCardInstallmentEntity>();
  const cycleOverrides = new Map<string, CreditCardTransactionCycleOverrideEntity>();
  const paymentPlans = new Map<string, CreditCardPaymentPlanEntity>();
  const transactions = new Map<string, TransactionEntity>();
  let seq = 1;
  const nextUuid = () => {
    const hex = String(seq++).padStart(12, '0');
    return `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`;
  };

  const hydrateCard = (c: CreditCardEntity) => ({
    ...c,
    currency: currencies.get(c.currencyId)!,
    liabilityAccount: accounts.get(c.liabilityAccountId)!,
    statements: Array.from(statements.values()).filter((s) => s.creditCardId === c.id),
    installmentPlans: Array.from(plans.values())
      .filter((p) => p.creditCardId === c.id)
      .map((p) => ({
        ...p,
        categoryAccount: accounts.get(p.categoryAccountId)!,
        interestExpenseAccount: p.interestExpenseAccountId
          ? accounts.get(p.interestExpenseAccountId)!
          : null,
        installments: Array.from(installments.values()).filter((i) => i.planId === p.id),
      })),
  });

  const em: any = {
    create: jest.fn((_entity: any, data: any) => ({ ...data })),
    find: jest.fn(async (entity: any, opts?: any) => {
      if (entity === AccountEntity) {
        return Array.from(accounts.values()).filter(
          (a) => !opts?.where?.userId || a.userId === opts.where.userId,
        );
      }
      if (entity === TransactionEntity) {
        const idFilter = opts?.where?.id?._value || opts?.where?.id;
        return Array.from(transactions.values())
          .filter((t) => !opts?.where?.userId || t.userId === opts.where.userId)
          .filter((t) => !Array.isArray(idFilter) || idFilter.includes(t.id))
          .map((t) => ({
            ...t,
            entries: (t.entries || []).map((e) => ({
              ...e,
              account: accounts.get(e.accountId)!,
            })),
          }));
      }
      if (entity === CreditCardEntity) {
        return Array.from(cards.values()).map(hydrateCard);
      }
      if (entity === CreditCardStatementEntity) {
        const periodFilter = opts?.where?.statementPeriod?._value || opts?.where?.statementPeriod;
        return Array.from(statements.values()).filter((s) => {
          if (opts?.where?.creditCardId && s.creditCardId !== opts.where.creditCardId) return false;
          if (Array.isArray(periodFilter) && !periodFilter.includes(s.statementPeriod))
            return false;
          return true;
        });
      }
      if (entity === CreditCardTransactionCycleOverrideEntity) {
        return Array.from(cycleOverrides.values()).filter(
          (o) => !opts?.where?.creditCardId || o.creditCardId === opts.where.creditCardId,
        );
      }
      if (entity === CreditCardPaymentPlanEntity) {
        return Array.from(paymentPlans.values()).filter(
          (p) => !opts?.where?.creditCardId || p.creditCardId === opts.where.creditCardId,
        );
      }
      if (entity === PeriodEntity || entity === BudgetEntity) {
        return [];
      }
      return [];
    }),
    findOne: jest.fn(async (entity: any, opts: any) => {
      if (entity === CurrencyEntity) {
        if (opts?.where?.id) return currencies.get(opts.where.id) || null;
        return currencies.get(pygId)!;
      }
      if (entity === AccountEntity) {
        if (opts?.where?.id) return accounts.get(opts.where.id) || null;
        if (opts?.where?.systemRole === 'CAPITAL') return accounts.get(capitalAccId)!;
        return null;
      }
      if (entity === CreditCardEntity) {
        if (opts?.where?.id) {
          const found = cards.get(opts.where.id);
          return found ? hydrateCard(found) : null;
        }
        if (opts?.where?.liabilityAccountId) {
          const found = Array.from(cards.values()).find(
            (c) =>
              c.liabilityAccountId === opts.where.liabilityAccountId &&
              (!opts?.where?.userId || c.userId === opts.where.userId),
          );
          return found ? hydrateCard(found) : null;
        }
        return null;
      }
      if (entity === CreditCardStatementEntity) {
        return (
          Array.from(statements.values()).find(
            (s) =>
              (!opts?.where?.creditCardId || s.creditCardId === opts.where.creditCardId) &&
              (!opts?.where?.statementPeriod || s.statementPeriod === opts.where.statementPeriod),
          ) || null
        );
      }
      if (entity === CreditCardTransactionCycleOverrideEntity) {
        return (
          Array.from(cycleOverrides.values()).find(
            (o) =>
              (!opts?.where?.creditCardId || o.creditCardId === opts.where.creditCardId) &&
              (!opts?.where?.transactionId || o.transactionId === opts.where.transactionId),
          ) || null
        );
      }
      if (entity === TransactionEntity) {
        const tx = transactions.get(opts?.where?.id);
        return tx || null;
      }
      if (entity === CreditCardInstallmentPlanEntity) {
        const p = plans.get(opts?.where?.id);
        if (!p) return null;
        return {
          ...p,
          installments: Array.from(installments.values()).filter((i) => i.planId === p.id),
        };
      }
      return null;
    }),
    save: jest.fn(async (entity: any, data: any) => {
      const saveSingle = (row: any) => {
        const id = row.id || nextUuid();
        const saved = { ...row, id, createdAt: row.createdAt || new Date(), updatedAt: new Date() };
        if (entity === AccountEntity) accounts.set(id, saved);
        if (entity === CreditCardEntity) cards.set(id, saved);
        if (entity === CreditCardStatementEntity) statements.set(id, saved);
        if (entity === CreditCardInstallmentPlanEntity) plans.set(id, saved);
        if (entity === CreditCardInstallmentEntity) installments.set(id, saved);
        if (entity === CreditCardTransactionCycleOverrideEntity) cycleOverrides.set(id, saved);
        if (entity === CreditCardPaymentPlanEntity) paymentPlans.set(id, saved);
        return saved;
      };
      if (Array.isArray(data)) return data.map(saveSingle);
      return saveSingle(data);
    }),
    update: jest.fn(async (entity: any, where: any, patch: any) => {
      if (entity === AccountEntity && where.id && accounts.has(where.id)) {
        Object.assign(accounts.get(where.id)!, patch);
      }
      if (entity === TransactionEntity && where.id && transactions.has(where.id)) {
        Object.assign(transactions.get(where.id)!, patch);
      }
    }),
    delete: jest.fn(async (entity: any, where: any) => {
      if (entity === CreditCardInstallmentEntity && where.planId) {
        for (const [k, v] of installments.entries()) {
          if (v.planId === where.planId) installments.delete(k);
        }
      }
      if (entity === CreditCardInstallmentPlanEntity && where.id) plans.delete(where.id);
      if (entity === CreditCardInstallmentPlanEntity && where.creditCardId) {
        for (const [k, v] of plans.entries()) {
          if (v.creditCardId === where.creditCardId) plans.delete(k);
        }
      }
      if (entity === CreditCardStatementEntity && where.creditCardId) {
        for (const [k, v] of statements.entries()) {
          if (v.creditCardId === where.creditCardId) statements.delete(k);
        }
      }
      if (entity === CreditCardTransactionCycleOverrideEntity) {
        if (where.id) cycleOverrides.delete(where.id);
        if (where.creditCardId) {
          for (const [k, v] of cycleOverrides.entries()) {
            if (v.creditCardId === where.creditCardId) cycleOverrides.delete(k);
          }
        }
      }
      if (entity === CreditCardPaymentPlanEntity) {
        if (where.id) paymentPlans.delete(where.id);
        if (where.creditCardId) {
          for (const [k, v] of paymentPlans.entries()) {
            if (v.creditCardId === where.creditCardId) paymentPlans.delete(k);
          }
        }
      }
      if (entity === CreditCardEntity && where.id) cards.delete(where.id);
      if (entity === AccountEntity && where.id) accounts.delete(where.id);
    }),
    createQueryBuilder: jest.fn((_entity?: any, _alias?: string) => {
      let filterAccountId: string | null = null;
      const qb: any = {
        delete: jest.fn().mockReturnThis(),
        from: jest.fn().mockReturnThis(),
        select: jest.fn().mockReturnThis(),
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn((_cond: string, params?: any) => {
          if (params?.liabilityAccountId) filterAccountId = params.liabilityAccountId;
          return qb;
        }),
        getRawMany: jest.fn(async () => {
          const ids: Array<{ transactionId: string }> = [];
          for (const tx of transactions.values()) {
            if (
              !filterAccountId ||
              (tx.entries || []).some((e) => e.accountId === filterAccountId)
            ) {
              ids.push({ transactionId: tx.id });
            }
          }
          return ids;
        }),
        execute: jest.fn().mockResolvedValue({ affected: 1 }),
      };
      return qb;
    }),
  };

  const dataSource = {
    transaction: jest.fn(async (_isoOrCb: any, maybeCb?: any) => {
      const cb = typeof _isoOrCb === 'function' ? _isoOrCb : maybeCb;
      return cb(em);
    }),
  } as unknown as DataSource;

  const systemAccountService = {
    resolveUniqueAccountName: jest.fn(async (_em: any, _u: string, desired: string) => desired),
    getOrCreateSystemAccount: jest.fn(async () => accounts.get(capitalAccId)!),
    postDoubleEntry: jest.fn(async (_em: any, _u: string, params: any) => {
      const txId = nextUuid();
      const tx = {
        id: txId,
        userId,
        accountingDate: params.accountingDate,
        description: params.description,
        originModule: params.originModule || 'MANUAL',
        originEntityId: params.originEntityId || null,
        entries: [
          {
            id: nextUuid(),
            transactionId: txId,
            accountId: params.debitAccountId,
            entryType: 'DEBIT',
            amount: params.amountBase,
            amountBase: params.amountBase,
            rateAtDate: 1,
          },
          {
            id: nextUuid(),
            transactionId: txId,
            accountId: params.creditAccountId,
            entryType: 'CREDIT',
            amount: params.amountBase,
            amountBase: params.amountBase,
            rateAtDate: 1,
          },
        ],
      } as unknown as TransactionEntity;
      transactions.set(txId, tx);
      return { transaction: tx, debitEntry: tx.entries[0], creditEntry: tx.entries[1] };
    }),
    postMultiEntry: jest.fn(async (_em: any, _u: string, params: any) => {
      const txId = nextUuid();
      const tx = {
        id: txId,
        userId,
        accountingDate: params.accountingDate,
        description: params.description,
        originModule: params.originModule || 'MANUAL',
        originEntityId: params.originEntityId || null,
        entries: params.entries.map((e: any) => ({
          id: nextUuid(),
          transactionId: txId,
          accountId: e.accountId,
          entryType: e.entryType,
          amount: e.amountBase,
          amountBase: e.amountBase,
          rateAtDate: 1,
        })),
      } as unknown as TransactionEntity;
      transactions.set(txId, tx);
      return { transaction: tx, entries: tx.entries };
    }),
    deleteTransactionWithBalances: jest.fn(async (_em: any, _u: string, txId: string) => {
      transactions.delete(txId);
    }),
  } as unknown as SystemAccountService;

  const userCurrencyService = {
    getUserBaseCurrency: jest.fn(
      async () => Array.from(currencies.values()).find((c) => c.isBase) || currencies.get(pygId)!,
    ),
    getRateToBase: jest.fn(async (_u: string, currencyId: string) =>
      Number(currencies.get(currencyId)?.rateToBase ?? 1),
    ),
    getRateMapForUser: jest.fn(
      async () =>
        new Map(Array.from(currencies.values()).map((c) => [c.id, Number(c.rateToBase ?? 1)])),
    ),
  } as unknown as UserCurrencyService;

  return {
    userId,
    pygId,
    currencies,
    bankAccId,
    expAccId,
    intExpAccId,
    capitalAccId,
    accounts,
    cards,
    statements,
    plans,
    installments,
    cycleOverrides,
    transactions,
    em,
    dataSource,
    systemAccountService,
    userCurrencyService,
  };
}

describe('Credit Cards Use Cases (Sub-Spec 01)', () => {
  it('creates EXISTING card with opening balance + 2 preexisting installment plans and auto-closes passed opening period', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const detail = await createUc.execute(h.userId, {
      name: 'Mastercard Ueno',
      currencyId: h.pygId,
      defaultClosingDay: 24,
      defaultDueDay: 10,
      creditLimit: 10000000,
      openingMode: 'EXISTING',
      openingDate: '2025-01-15',
      openingBalance: 1500000,
      counterpartType: 'CAPITAL_ADJUSTMENT',
      preexistingInstallments: [
        {
          description: 'Heladera',
          startInstallmentNumber: 4,
          installmentsCount: 12,
          principalPerInstallment: 200000,
          withInterest: true,
          interestPerInstallment: 20000,
        },
        {
          description: 'TV',
          startInstallmentNumber: 2,
          installmentsCount: 4,
          principalPerInstallment: 300000,
          withInterest: false,
          interestPerInstallment: 0,
        },
      ],
    });

    // Opening balance (1.5M) + Heladera (9 * 200k = 1.8M + 9 * 20k unposted interest = 180k) + TV (3 * 300k = 900k) = 4.38M
    expect(detail.card.liabilityAccountName).toBe('Mastercard Ueno');
    expect(detail.card.totalDebt).toBe(4380000);
    expect(detail.selectedCycle.unpostedInstallmentInterest).toBe(180000);
    expect(detail.card.totalDebt - detail.selectedCycle.unpostedInstallmentInterest).toBe(4200000);
    expect(detail.installmentPlans).toHaveLength(2);
    // Opening period 2025-01 was in the past vs today => auto-closed!
    const openingCycle = detail.cycles.find((c) => c.period === '2025-01');
    expect(openingCycle?.derivedStatus).toBe('CLOSED');
    expect(openingCycle?.totalStatement).toBe(1500000);
  });

  it('creates N-installment plan with grace & A1 interest (does NOT post interest on purchase day) and cleanly deletes plan', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const deletePlanUc = new DeleteInstallmentPlanUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Itaú',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        creditLimit: 8000000,
        openingMode: 'NEW',
      }),
    );

    const afterPlan = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Notebook Pro',
        purchaseDate: '2026-12-01',
        categoryAccountId: h.expAccId,
        totalCapital: 3000000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2027-01', // +30d grace
        withInterest: true,
        interestInputMode: 'TOTAL_INSTALLMENT_AMOUNT',
        totalInstallmentAmount: 1100000,
        isPreexisting: false,
      }),
    );

    expect(afterPlan.installmentPlans).toHaveLength(1);
    const plan = afterPlan.installmentPlans[0];
    expect(plan.installments.every((i) => i.interestTransactionId === null)).toBe(true);
    expect(plan.installments[0].interestAmount).toBe(100000);
    // Only 1 purchase transaction was posted (for capital 3M, zero interest posted yet)
    expect(h.transactions.size).toBe(1);
    expect(afterPlan.card.availableCredit).toBe(5000000);

    const afterDelete = await deletePlanUc.execute(h.userId, cardRes.card.id, plan.id);
    expect(afterDelete.installmentPlans).toHaveLength(0);
    expect(h.transactions.size).toBe(0);
  });

  it('records Payment (touchesCash = true) and Refund (touchesCash = false) separately, and enforces archive & delete guards', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const payUc = new RecordCreditCardPaymentUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const refUc = new RecordCreditCardRefundUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const archiveUc = new ToggleArchiveCreditCardUseCase(h.dataSource, h.userCurrencyService);
    const deleteCardUc = new DeleteCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const updateCardUc = new UpdateCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const created = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Clásica',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    await updateCardUc.execute(h.userId, created.card.id, {
      name: 'Visa Gold',
      creditLimit: 5000000,
    });
    expect(h.accounts.get(created.card.liabilityAccountId)?.name).toBe('Visa Gold');

    // Clean card with 0 extra movements can be deleted
    const deletedRes = await deleteCardUc.execute(h.userId, created.card.id);
    expect(deletedRes).toEqual({ success: true, action: 'DELETED' });

    // Create another card with opening balance 500,000
    const active = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Mastercard',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingBalance: 500000,
      }),
    );

    // Archive blocked while debt > 0
    await expect(archiveUc.archive(h.userId, active.card.id)).rejects.toThrow(BadRequestException);

    // Refund 100,000 (touchesCash = false -> does NOT count as payment)
    const afterRefund = await refUc.execute(h.userId, active.card.id, {
      counterpartAccountId: h.expAccId,
      amount: 100000,
      refundedAt: active.card.openingDate,
      description: 'Descuento comercio',
    });
    expect(afterRefund.selectedCycle.refundsAndCredits).toBe(-100000);
    expect(afterRefund.selectedCycle.paymentsRealized).toBe(0);
    expect(afterRefund.card.totalDebt).toBe(400000);

    // Cannot physically delete card with refund movement
    await expect(deleteCardUc.execute(h.userId, active.card.id)).rejects.toThrow(
      BadRequestException,
    );

    // Pay remaining 400,000 from bank
    const afterPay = await payUc.execute(h.userId, active.card.id, {
      cashAccountId: h.bankAccId,
      amount: 400000,
      paidAt: active.card.openingDate,
    });
    expect(afterPay.selectedCycle.paymentsRealized).toBe(-400000);
    expect(afterPay.card.totalDebt).toBe(0);

    // Archive succeeds at 0 debt, and reactivate restores ACTIVE
    const archived = await archiveUc.archive(h.userId, active.card.id);
    expect(archived.card.status).toBe('INACTIVE');
    expect(h.accounts.get(active.card.liabilityAccountId)?.status).toBe('INACTIVE');

    const reactivated = await archiveUc.reactivate(h.userId, active.card.id);
    expect(reactivated.card.status).toBe('ACTIVE');
    expect(h.accounts.get(active.card.liabilityAccountId)?.status).toBe('ACTIVE');
  });
});

describe('Credit Cards Use Cases (Sub-Spec 02)', () => {
  it('closes statement with A1 interest override, compound closing charges & balance adjustment, then cascades needsReview on re-edit', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const closeUc = new CloseOrAdjustStatementUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Itaú',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-09-01',
        openingBalance: 0,
      }),
    );

    const withPlan = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Laptop',
        purchaseDate: '2026-09-10',
        categoryAccountId: h.expAccId,
        totalCapital: 2000000,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2026-09',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 50000,
      }),
    );
    const inst1 = withPlan.installmentPlans[0].installments[0];

    // Close Sep 2026: override A1 interest to 60,000 + dynamic charge 20,000 + nextClosingDate
    const closedSep = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-09',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-09-25',
        dueDate: '2026-10-12',
        nextClosingDate: '2026-10-26',
        nextDueDate: '2026-11-11',
        minimumPayment: 250000,
        closingCharges: [{ concept: 'Mantenimiento', expenseAccountId: h.expAccId, amount: 20000 }],
        installmentInterestOverrides: [{ installmentId: inst1.id, interestAmount: 60000 }],
        catchUpOlderPending: false,
      }),
    );

    expect(closedSep.selectedCycle.derivedStatus).toBe('CLOSED');
    // 1M capital + 60k interest + 20k closing charge = 1,080,000
    expect(closedSep.selectedCycle.totalStatement).toBe(1080000);
    expect(closedSep.selectedCycle.unpostedInstallmentInterest).toBe(0);
    const octWin = closedSep.cycles.find((c) => c.period === '2026-10');
    expect(octWin?.closingDate).toBe('2026-10-26');

    // Close Oct 2026 with balance adjustment matching bankTotal 2,150,000
    const closedOct = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-10',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-10-26',
        dueDate: '2026-11-11',
        balanceAdjustment: {
          bankTotal: 2150000,
          counterpartType: 'CAPITAL_ADJUSTMENT',
        },
        catchUpOlderPending: false,
      }),
    );
    expect(closedOct.selectedCycle.totalStatement).toBe(2150000);
    expect(closedOct.selectedCycle.balanceAdjustment).toBe(20000); // 1.08M + 1M + 50k = 2.13M -> +20k adj

    // Re-edit Sep 2026 changing closing charge from 20k to 30k => Oct must become NEEDS_REVIEW!
    const reeditedSep = await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-09',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-09-25',
        dueDate: '2026-10-12',
        closingCharges: [{ concept: 'Mantenimiento', expenseAccountId: h.expAccId, amount: 30000 }],
        catchUpOlderPending: false,
      }),
    );
    expect(reeditedSep.selectedCycle.totalStatement).toBe(1090000);
    const octAfterReedit = reeditedSep.cycles.find((c) => c.period === '2026-10');
    expect(octAfterReedit?.derivedStatus).toBe('NEEDS_REVIEW');
  });

  it('handles cycle overrides (without changing accountingDate) and retroactive needsReview trigger only on closed statements', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const closeUc = new CloseOrAdjustStatementUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const overrideUc = new SetTransactionCycleOverrideUseCase(h.dataSource, h.userCurrencyService);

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
    const purchaseTx = await (h.systemAccountService as any).postDoubleEntry(h.em, h.userId, {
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
      purchaseTx.transaction.id,
      { targetStatementPeriod: '2026-10' },
      { requestedPeriod: '2026-09' },
    );
    expect(moved.selectedCycle.totalStatement).toBe(100000);
    expect(h.transactions.get(purchaseTx.transaction.id)?.accountingDate).toBe('2026-09-24');

    // Revert back to Sep (2026-09)
    const reverted = await overrideUc.execute(
      h.userId,
      cardRes.card.id,
      purchaseTx.transaction.id,
      { targetStatementPeriod: null },
      { requestedPeriod: '2026-09' },
    );
    expect(reverted.selectedCycle.totalStatement).toBe(350000);

    const cardAcc = h.accounts.get(cardRes.card.liabilityAccountId)!;

    // While Oct ('2026-10') is PENDING_CLOSE (not closed), retroactive edit MUST NOT set needsReview
    await markClosedCreditCardStatementsForReview(h.em, h.userId, [
      { account: cardAcc, accountingDate: '2026-10-15' },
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

    await markClosedCreditCardStatementsForReview(h.em, h.userId, [
      { account: cardAcc, accountingDate: '2026-10-15' },
    ]);
    const octSt = Array.from(h.statements.values()).find((s) => s.statementPeriod === '2026-10');
    expect(octSt?.needsReview).toBe(true);
  });

  it('catches up multiple pending statements in Case A (bankTotal absorbs A1) and Case B (posts skipped A1 interests)', async () => {
    // Case A: bankTotal absorbs skipped A1
    const hA = createInMemoryCardHarness();
    const createA = new CreateCreditCardUseCase(
      hA.dataSource,
      hA.systemAccountService,
      hA.userCurrencyService,
    );
    const planA = new CreateInstallmentPlanUseCase(
      hA.dataSource,
      hA.systemAccountService,
      hA.userCurrencyService,
    );
    const closeA = new CloseOrAdjustStatementUseCase(
      hA.dataSource,
      hA.systemAccountService,
      hA.userCurrencyService,
    );

    const cardA = await createA.execute(
      hA.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa CatchUp A',
        currencyId: hA.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2025-05-01',
        openingBalance: 100000,
      }),
    );
    await planA.execute(
      hA.userId,
      cardA.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan A',
        purchaseDate: '2025-05-10',
        categoryAccountId: hA.expAccId,
        totalCapital: 600000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2025-06',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 25000,
      }),
    );

    const afterCatchupA = await closeA.execute(
      hA.userId,
      cardA.card.id,
      '2025-08',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2025-08-24',
        dueDate: '2025-09-10',
        balanceAdjustment: {
          bankTotal: 750000,
          counterpartType: 'CAPITAL_ADJUSTMENT',
        },
        catchUpOlderPending: true,
      }),
    );
    const junA = afterCatchupA.cycles.find((c) => c.period === '2025-06');
    const julA = afterCatchupA.cycles.find((c) => c.period === '2025-07');
    expect(junA?.derivedStatus).toBe('CLOSED_BY_CATCHUP');
    expect(julA?.derivedStatus).toBe('CLOSED_BY_CATCHUP');
    expect(afterCatchupA.selectedCycle.totalStatement).toBe(750000);
    expect(afterCatchupA.selectedCycle.unpostedInstallmentInterest).toBe(0);
    const instsA = afterCatchupA.installmentPlans[0].installments;
    expect(
      instsA.filter((i) => i.targetStatementPeriod < '2025-08').every((i) => i.absorbedByCatchup),
    ).toBe(true);
    expect(
      Boolean(instsA.find((i) => i.targetStatementPeriod === '2025-08')?.interestTransactionId),
    ).toBe(true);

    // Case B: NO bankTotal posts skipped A1 interests automatically on skipped closing dates
    const hB = createInMemoryCardHarness();
    const createB = new CreateCreditCardUseCase(
      hB.dataSource,
      hB.systemAccountService,
      hB.userCurrencyService,
    );
    const planB = new CreateInstallmentPlanUseCase(
      hB.dataSource,
      hB.systemAccountService,
      hB.userCurrencyService,
    );
    const closeB = new CloseOrAdjustStatementUseCase(
      hB.dataSource,
      hB.systemAccountService,
      hB.userCurrencyService,
    );

    const cardB = await createB.execute(
      hB.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa CatchUp B',
        currencyId: hB.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2025-05-01',
        openingBalance: 100000,
      }),
    );
    await planB.execute(
      hB.userId,
      cardB.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan B',
        purchaseDate: '2025-05-10',
        categoryAccountId: hB.expAccId,
        totalCapital: 600000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2025-06',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 25000,
      }),
    );

    const afterCatchupB = await closeB.execute(
      hB.userId,
      cardB.card.id,
      '2025-08',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2025-08-24',
        dueDate: '2025-09-10',
        catchUpOlderPending: true,
      }),
    );
    expect(afterCatchupB.selectedCycle.unpostedInstallmentInterest).toBe(0);
    // 100k opening + 600k capital + 3 * 25k A1 interests posted = 775,000
    expect(afterCatchupB.selectedCycle.totalStatement).toBe(775000);
    expect(
      afterCatchupB.installmentPlans[0].installments.every(
        (i) => Boolean(i.interestTransactionId) && !i.absorbedByCatchup,
      ),
    ).toBe(true);
  });

  it('decays, refunds (partial & 0-billed grace) and cleanly undoes installment plan terminations', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const planUc = new CreateInstallmentPlanUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const decayUc = new DecayInstallmentPlanUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const refundUc = new RefundInstallmentPlanUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const undoUc = new UndoInstallmentPlanTerminationUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa Planes',
        currencyId: h.pygId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'NEW',
      }),
    );

    const withPlan1 = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan Decaer',
        purchaseDate: '2026-12-01',
        categoryAccountId: h.expAccId,
        totalCapital: 900000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: '2026-12',
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 20000,
      }),
    );
    const planId1 = withPlan1.installmentPlans[0].id;

    const decayed = await decayUc.execute(
      h.userId,
      cardRes.card.id,
      planId1,
      DecayInstallmentPlanRequestSchema.parse({
        decayDate: '2026-12-10',
        decayFee: 15000,
      }),
    );
    expect(decayed.installmentPlans[0].status).toBe('DECAYED');
    expect(decayed.selectedCycle.totalStatement).toBe(935000); // 900k cap + 20k inst1 int + 15k fee
    expect(decayed.card.futureInstallments).toBe(0);

    const undoneDecay = await undoUc.execute(h.userId, cardRes.card.id, planId1);
    expect(undoneDecay.installmentPlans[0].status).toBe('ACTIVE');
    expect(undoneDecay.card.futureInstallments).toBe(600000);

    // Partial refund in 2026-12 (inst 1 billed = 300k, inst 2 & 3 future = 600k)
    const refunded = await refundUc.execute(
      h.userId,
      cardRes.card.id,
      planId1,
      RefundInstallmentPlanRequestSchema.parse({
        refundDate: '2026-12-12',
      }),
    );
    expect(refunded.installmentPlans[0].status).toBe('REFUNDED');
    expect(refunded.selectedCycle.paymentsRealized).toBe(0); // Never in Pagos!
    expect(refunded.selectedCycle.refundsAndCredits).toBe(-300000); // Only billedCapital!
    expect(refunded.card.futureInstallments).toBe(0);
    // Only unposted inst1 interest (20k) remains if statement unclosed
    expect(refunded.selectedCycle.totalStatement).toBe(20000);

    const undoneRefund = await undoUc.execute(h.userId, cardRes.card.id, planId1);
    expect(undoneRefund.installmentPlans[0].status).toBe('ACTIVE');
    expect(undoneRefund.card.futureInstallments).toBe(600000);

    // 0-billed grace period plan refund
    const withGrace = await planUc.execute(
      h.userId,
      cardRes.card.id,
      CreateCreditCardInstallmentPlanRequestSchema.parse({
        description: 'Plan Gracia',
        purchaseDate: '2026-12-05',
        categoryAccountId: h.expAccId,
        totalCapital: 1000000,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        firstStatementPeriod: '2027-01',
        withInterest: false,
      }),
    );

    // Close 2026-12 statement first, then refund the 0-billed 2027-01 grace plan
    const closeUc = new CloseOrAdjustStatementUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    await closeUc.execute(
      h.userId,
      cardRes.card.id,
      '2026-12',
      CloseOrAdjustStatementRequestSchema.parse({
        closingDate: '2026-12-24',
        dueDate: '2027-01-10',
        catchUpOlderPending: false,
      }),
    );

    const gracePlan = withGrace.installmentPlans.find((p) => p.description === 'Plan Gracia')!;
    const refundedGrace = await refundUc.execute(
      h.userId,
      cardRes.card.id,
      gracePlan.id,
      RefundInstallmentPlanRequestSchema.parse({
        refundDate: '2026-12-15',
      }),
    );
    expect(
      refundedGrace.installmentPlans.find((p) => p.id === gracePlan.id)?.refundedBilledCapital,
    ).toBe(0);
    // 0-billed grace refund must NOT trigger Revisar cambios on already-closed 2026-12
    const decAfterGraceRefund = refundedGrace.cycles.find((c) => c.period === '2026-12');
    expect(decAfterGraceRefund?.derivedStatus).toBe('CLOSED');

    const undoneGrace = await undoUc.execute(h.userId, cardRes.card.id, gracePlan.id);
    const decAfterUndoGrace = undoneGrace.cycles.find((c) => c.period === '2026-12');
    expect(decAfterUndoGrace?.derivedStatus).toBe('CLOSED');
  });
});

describe('Credit Cards Use Cases & Adapter (Sub-Spec 03)', () => {
  it('upserts 12m payment plan, resets to Totalero and emits base-converted INFLOW/OUTFLOW in CreditCardCashFlowAdapter', async () => {
    const h = createInMemoryCardHarness();
    const createUc = new CreateCreditCardUseCase(
      h.dataSource,
      h.systemAccountService,
      h.userCurrencyService,
    );
    const getPlanUc = new GetCreditCardPaymentPlanUseCase(h.dataSource, h.userCurrencyService);
    const upsertPlanUc = new UpsertCreditCardPaymentPlanUseCase(
      h.dataSource,
      h.userCurrencyService,
    );

    // Add USD currency at 7,500 rateToBase
    const usdId = '99999999-9999-4999-8999-999999999999';
    h.currencies.set(usdId, {
      id: usdId,
      code: 'USD',
      name: 'Dólar',
      symbol: 'u$s',
      decimalPlaces: 2,
      rateToBase: 7500,
      isBase: false,
    } as CurrencyEntity);
    h.accounts.get(h.bankAccId)!.currencyId = h.pygId;

    const cardRes = await createUc.execute(
      h.userId,
      CreateCreditCardRequestSchema.parse({
        name: 'Visa USD',
        currencyId: usdId,
        defaultClosingDay: 24,
        defaultDueDay: 10,
        openingMode: 'EXISTING',
        openingDate: '2026-10-01',
        openingBalance: 100, // 100 USD = 750,000 PYG
      }),
    );

    const updated = await upsertPlanUc.execute(
      h.userId,
      cardRes.card.id,
      UpsertCreditCardPaymentPlanRequestSchema.parse({
        items: [{ duePeriod: '2026-12', plannedUsage: 50, plannedPayment: 40 }],
      }),
      { referenceDate: '2026-12-10' },
    );
    expect(updated.rows).toHaveLength(12);
    expect(updated.rows[0].plannedUsage).toBe(50);
    expect(updated.rows[0].forecastInflowBase).toBe(375000); // 50 USD * 7500
    expect(updated.rows[0].forecastOutflowBase).toBe(300000); // 40 USD * 7500

    // Adapter emits scheduled items across [2026-12-01 .. 2027-11-30]
    const adapterRepo = {
      find: jest.fn(async () =>
        Array.from(h.cards.values()).map((c) => ({
          ...c,
          currency:
            c.currencyId === usdId
              ? {
                  id: usdId,
                  code: 'USD',
                  name: 'Dólar',
                  symbol: 'u$s',
                  decimalPlaces: 2,
                  rateToBase: 7500,
                  isBase: false,
                }
              : undefined,
          liabilityAccount: h.accounts.get(c.liabilityAccountId)!,
          statements: Array.from(h.statements.values()),
          installmentPlans: [],
        })),
      ),
      manager: h.em,
    } as any;

    const adapter = new CreditCardCashFlowAdapter(adapterRepo, h.userCurrencyService);
    const items = await adapter.getScheduledCashFlowItems(
      h.userId,
      '2026-12-01',
      '2027-11-30',
      '2026-12-10',
    );
    const inflow = items.find((i) => i.sourceId === `${cardRes.card.id}:2026-12:usage`);
    const outflow = items.find((i) => i.sourceId === `${cardRes.card.id}:2026-12:outflow`);
    expect(inflow?.direction).toBe('INFLOW');
    expect(inflow?.amount).toBe(375000);
    expect(outflow?.direction).toBe('OUTFLOW');
    expect(outflow?.amount).toBe(300000);

    // Reset to Totalero clears rows
    const resetRes = await upsertPlanUc.execute(
      h.userId,
      cardRes.card.id,
      UpsertCreditCardPaymentPlanRequestSchema.parse({ resetToTotalero: true }),
      { referenceDate: '2026-12-10' },
    );
    expect(resetRes.rows.every((r) => r.isTotalero && r.plannedUsage === 0)).toBe(true);

    const fetched = await getPlanUc.execute(h.userId, cardRes.card.id, {
      referenceDate: '2026-12-10',
    });
    expect(fetched.rows).toHaveLength(12);
  });
});
