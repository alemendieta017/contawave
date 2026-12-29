import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { CreditCardBudgetQueryPort } from '@/credit-cards/application/ports/credit-card-budget-query.port';
import { CreditCardReadService } from '@/credit-cards/application/services/credit-card-read.service';
import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallment,
  CreditCardInstallmentPlan,
  CreditCardPaymentPlanItem,
  CreditCardStatement,
  CreditCardStatus,
  CreditCardTransactionCycleOverride,
} from '@/credit-cards/domain/models/credit-card.model';
import {
  CreditCardRepository,
  NewCreditCardInput,
  SaveCreditCardCycleOverrideInput,
  SaveCreditCardInstallmentInput,
  SaveCreditCardInstallmentPlanInput,
  SaveCreditCardPaymentPlanItemInput,
  SaveCreditCardStatementInput,
} from '@/credit-cards/domain/repositories/credit-card.repository';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { Currency } from '@/currencies/domain/models/currency.model';
import { CurrencyRepository } from '@/currencies/domain/repositories/currency.repository';
import { CreditCardReviewPort } from '@/ledger/application/ports/credit-card-review.port';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { Transaction } from '@/ledger/domain/models/ledger.model';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { PersistedStatementSnapshot } from '@sistema-contable/shared';

export function createInMemoryCardHarness() {
  const userId = '11111111-1111-4111-8111-111111111111';
  const pygId = '22222222-2222-4222-8222-222222222222';
  const bankAccId = '33333333-3333-4333-8333-333333333333';
  const expAccId = '44444444-4444-4444-8444-444444444444';
  const intExpAccId = '55555555-5555-4555-8555-555555555555';
  const capitalAccId = '66666666-6666-4666-8666-666666666666';

  const currencies = new Map<string, Currency>([
    [
      pygId,
      {
        id: pygId,
        code: 'PYG',
        name: 'Guaraní',
        symbol: '₲',
        rateToBase: 1,
        defaultRateToUsd: 7500,
        isBase: true,
        decimalPlaces: 0,
      },
    ],
  ]);

  const accounts = new Map<string, Account>([
    [bankAccId, new Account(bankAccId, userId, 'Banco Itaú', 'ASSET', pygId, null, 'ACTIVE', true)],
    [
      expAccId,
      new Account(expAccId, userId, 'Electrodomésticos', 'EXPENSE', pygId, null, 'ACTIVE', false),
    ],
    [
      intExpAccId,
      new Account(
        intExpAccId,
        userId,
        'Intereses y Cargos Financieros',
        'EXPENSE',
        pygId,
        null,
        'ACTIVE',
        false,
      ),
    ],
    [
      capitalAccId,
      new Account(
        capitalAccId,
        userId,
        'Capital',
        'EQUITY',
        pygId,
        null,
        'ACTIVE',
        false,
        null,
        'CAPITAL',
      ),
    ],
  ]);

  const cards = new Map<string, CreditCard>();
  const statements = new Map<string, CreditCardStatement>();
  const plans = new Map<string, CreditCardInstallmentPlan>();
  const installments = new Map<string, CreditCardInstallment>();
  const cycleOverrides = new Map<string, CreditCardTransactionCycleOverride>();
  const paymentPlans = new Map<string, CreditCardPaymentPlanItem>();
  const transactions = new Map<string, CardLedgerTransactionInput>();
  let q2OutflowsByPeriod: Record<string, number> = {};

  let seq = 1;
  const nextUuid = () => {
    const hex = String(seq++).padStart(12, '0');
    return `aaaaaaaa-aaaa-4aaa-8aaa-${hex}`;
  };

  const hydrateCard = (c: CreditCard): CreditCard => {
    const curr = currencies.get(c.currencyId);
    const liab = accounts.get(c.liabilityAccountId);
    return {
      ...c,
      currency: curr
        ? {
            id: curr.id,
            code: curr.code,
            symbol: curr.symbol,
            decimalPlaces: curr.decimalPlaces,
            rateToBase: curr.rateToBase,
          }
        : undefined,
      liabilityAccount: liab
        ? {
            id: liab.id!,
            name: liab.name,
            status: liab.status,
          }
        : undefined,
      statements: Array.from(statements.values())
        .filter((s) => s.creditCardId === c.id)
        .map((s) => ({ ...s })),
      installmentPlans: Array.from(plans.values())
        .filter((p) => p.creditCardId === c.id)
        .map((p) => ({
          ...p,
          categoryAccountName: accounts.get(p.categoryAccountId)?.name ?? null,
          interestExpenseAccountName: p.interestExpenseAccountId
            ? (accounts.get(p.interestExpenseAccountId)?.name ?? null)
            : null,
          installments: Array.from(installments.values())
            .filter((i) => i.planId === p.id)
            .map((i) => ({ ...i })),
        })),
    };
  };

  const hydrateTransaction = (tx: CardLedgerTransactionInput): CardLedgerTransactionInput => ({
    ...tx,
    entries: (tx.entries || []).map((e) => {
      const acc = accounts.get(e.accountId);
      return {
        ...e,
        account: acc
          ? { name: acc.name, isCashOrBank: acc.isCashOrBank, systemRole: acc.systemRole ?? null }
          : null,
      };
    }),
  });

  const txManager = {
    runInTransaction: jest.fn(async <T>(work: () => Promise<T>) => work()),
  } as unknown as jest.Mocked<TransactionManager>;

  const creditCardRepository: jest.Mocked<CreditCardRepository> = {
    findById: jest.fn(async (id: string, uId: string) => {
      const found = cards.get(id);
      if (!found || found.userId !== uId) return null;
      return hydrateCard(found);
    }),
    findByUser: jest.fn(async (uId: string, status?: CreditCardStatus) => {
      return Array.from(cards.values())
        .filter((c) => c.userId === uId && (!status || c.status === status))
        .map(hydrateCard);
    }),
    saveCard: jest.fn(async (input: NewCreditCardInput) => {
      const id = input.id || nextUuid();
      const existing = cards.get(id);
      const saved: CreditCard = {
        ...input,
        id,
        createdAt: existing?.createdAt ?? new Date(),
        updatedAt: new Date(),
      };
      cards.set(id, saved);
      return hydrateCard(saved);
    }),
    updateTransactionOrigin: jest.fn(async (txId: string, _originEntityId: string) => {
      const tx = transactions.get(txId);
      if (tx) {
        transactions.set(txId, { ...tx });
      }
    }),
    findStatement: jest.fn(async (creditCardId: string, statementPeriod: string) => {
      const found = Array.from(statements.values()).find(
        (s) => s.creditCardId === creditCardId && s.statementPeriod === statementPeriod,
      );
      return found ? { ...found } : null;
    }),
    findStatementsByPeriods: jest.fn(async (creditCardId: string, periods: string[]) => {
      return Array.from(statements.values())
        .filter((s) => s.creditCardId === creditCardId && periods.includes(s.statementPeriod))
        .map((s) => ({ ...s }));
    }),
    findStatementsByCard: jest.fn(async (creditCardId: string) => {
      return Array.from(statements.values())
        .filter((s) => s.creditCardId === creditCardId)
        .map((s) => ({ ...s }));
    }),
    saveStatement: jest.fn(async (st: SaveCreditCardStatementInput) => {
      const id = st.id || nextUuid();
      const existing = statements.get(id);
      const now = new Date();
      const saved: CreditCardStatement = {
        ...st,
        id,
        createdAt: existing?.createdAt ?? st.createdAt ?? now,
        updatedAt: existing ? now : (st.updatedAt ?? now),
      };
      statements.set(id, saved);
      return { ...saved };
    }),
    saveStatements: jest.fn(async (sts: SaveCreditCardStatementInput[]) => {
      return sts.map((st) => {
        const id = st.id || nextUuid();
        const existing = statements.get(id);
        const now = new Date();
        const saved: CreditCardStatement = {
          ...st,
          id,
          createdAt: existing?.createdAt ?? st.createdAt ?? now,
          updatedAt: existing ? now : (st.updatedAt ?? now),
        };
        statements.set(id, saved);
        return { ...saved };
      });
    }),
    deleteStatement: jest.fn(async (id: string) => {
      statements.delete(id);
    }),
    findInstallmentPlan: jest.fn(async (planId: string, creditCardId: string) => {
      const p = plans.get(planId);
      if (!p || p.creditCardId !== creditCardId) return null;
      return {
        ...p,
        installments: Array.from(installments.values())
          .filter((i) => i.planId === p.id)
          .map((i) => ({ ...i })),
      };
    }),
    saveInstallmentPlan: jest.fn(async (plan: SaveCreditCardInstallmentPlanInput) => {
      const id = plan.id || nextUuid();
      const existing = plans.get(id);
      const saved: CreditCardInstallmentPlan = {
        ...plan,
        id,
        createdAt: existing?.createdAt ?? new Date(),
      };
      plans.set(id, saved);
      return { ...saved };
    }),
    saveInstallments: jest.fn(async (insts: SaveCreditCardInstallmentInput[]) => {
      return insts.map((inst) => {
        const id = inst.id || nextUuid();
        const saved: CreditCardInstallment = { ...inst, id };
        installments.set(id, saved);
        return { ...saved };
      });
    }),
    deleteInstallmentsByPlan: jest.fn(async (planId: string) => {
      for (const [k, v] of installments.entries()) {
        if (v.planId === planId) installments.delete(k);
      }
    }),
    deleteInstallmentsByIds: jest.fn(async (ids: string[]) => {
      const idSet = new Set(ids);
      for (const [k] of installments.entries()) {
        if (idSet.has(k)) installments.delete(k);
      }
    }),
    deleteInstallmentPlan: jest.fn(async (planId: string) => {
      plans.delete(planId);
    }),
    findCycleOverride: jest.fn(async (creditCardId: string, transactionId: string) => {
      const found = Array.from(cycleOverrides.values()).find(
        (o) => o.creditCardId === creditCardId && o.transactionId === transactionId,
      );
      return found ? { ...found } : null;
    }),
    loadCycleOverridesForCard: jest.fn(async (creditCardId: string) => {
      const result = new Map<string, string>();
      for (const o of cycleOverrides.values()) {
        if (o.creditCardId === creditCardId) {
          result.set(o.transactionId, o.targetStatementPeriod);
        }
      }
      return result;
    }),
    saveCycleOverride: jest.fn(async (override: SaveCreditCardCycleOverrideInput) => {
      const id = override.id || nextUuid();
      const saved: CreditCardTransactionCycleOverride = {
        ...override,
        id,
        createdAt: new Date(),
      };
      cycleOverrides.set(id, saved);
      return { ...saved };
    }),
    deleteCycleOverride: jest.fn(async (id: string) => {
      cycleOverrides.delete(id);
    }),
    findPaymentPlanItems: jest.fn(async (creditCardId: string) => {
      return Array.from(paymentPlans.values())
        .filter((p) => p.creditCardId === creditCardId)
        .map((p) => ({ ...p }));
    }),
    savePaymentPlanItem: jest.fn(async (item: SaveCreditCardPaymentPlanItemInput) => {
      const id = item.id || nextUuid();
      const saved: CreditCardPaymentPlanItem = {
        ...item,
        id,
        updatedAt: new Date(),
      };
      paymentPlans.set(id, saved);
      return { ...saved };
    }),
    deletePaymentPlanItem: jest.fn(async (id: string) => {
      paymentPlans.delete(id);
    }),
    deletePaymentPlanByCard: jest.fn(async (creditCardId: string) => {
      for (const [k, v] of paymentPlans.entries()) {
        if (v.creditCardId === creditCardId) paymentPlans.delete(k);
      }
    }),
    loadCardTransactions: jest.fn(async (uId: string, liabilityAccountId: string) => {
      return Array.from(transactions.values())
        .filter(
          (tx) =>
            (!tx.userId || tx.userId === uId) &&
            (tx.entries || []).some((e) => e.accountId === liabilityAccountId),
        )
        .map(hydrateTransaction);
    }),
    findTransactionById: jest.fn(async (txId: string, uId: string) => {
      const tx = transactions.get(txId);
      if (!tx || (tx.userId && tx.userId !== uId)) return null;
      return hydrateTransaction(tx);
    }),
    deleteCardGraph: jest.fn(
      async (
        _uId: string,
        cardId: string,
        liabilityAccountId: string,
        deleteTransactions?: () => Promise<void>,
      ) => {
        for (const [k, p] of plans.entries()) {
          if (p.creditCardId === cardId) {
            for (const [ik, inst] of installments.entries()) {
              if (inst.planId === p.id) installments.delete(ik);
            }
            plans.delete(k);
          }
        }
        for (const [k, pp] of paymentPlans.entries()) {
          if (pp.creditCardId === cardId) paymentPlans.delete(k);
        }
        for (const [k, co] of cycleOverrides.entries()) {
          if (co.creditCardId === cardId) cycleOverrides.delete(k);
        }
        for (const [k, st] of statements.entries()) {
          if (st.creditCardId === cardId) statements.delete(k);
        }
        cards.delete(cardId);
        if (deleteTransactions) {
          await deleteTransactions();
        }
        accounts.delete(liabilityAccountId);
      },
    ),
  };

  const accountRepository: jest.Mocked<AccountRepository> = {
    findById: jest.fn(async (id: string, uId: string) => {
      const acc = accounts.get(id);
      if (!acc || acc.userId !== uId) return null;
      return acc;
    }),
    findByIdForUpdate: jest.fn(async (id: string, uId: string) => {
      const acc = accounts.get(id);
      if (!acc || acc.userId !== uId) return null;
      return acc;
    }),
    findBySystemRoleForUpdate: jest.fn(async (uId: string, role) => {
      return (
        Array.from(accounts.values()).find((a) => a.userId === uId && a.systemRole === role) ?? null
      );
    }),
    findByNameAndTypeForUpdate: jest.fn(async (uId: string, name: string, type) => {
      return (
        Array.from(accounts.values()).find(
          (a) => a.userId === uId && a.name === name && a.type === type,
        ) ?? null
      );
    }),
    findByUser: jest.fn(async (uId: string, status) => {
      return Array.from(accounts.values()).filter(
        (a) => a.userId === uId && (!status || status === 'ALL' || a.status === status),
      );
    }),
    save: jest.fn(async (acc: Account) => {
      const id = acc.id || nextUuid();
      const saved = new Account(
        id,
        acc.userId,
        acc.name,
        acc.type,
        acc.currencyId,
        acc.parentId,
        acc.status,
        acc.isCashOrBank,
        acc.metadata,
        acc.systemRole,
        acc.isControlAccount,
        acc.controlType,
      );
      accounts.set(id, saved);
      return saved;
    }),
    delete: jest.fn(async (id: string) => {
      accounts.delete(id);
    }),
    countJournalEntries: jest.fn(async (_accountId: string) => 0),
    countChildAccounts: jest.fn(async (_parentId: string) => 0),
  };

  const currencyRepository = {
    findById: jest.fn(async (id: string) => currencies.get(id) ?? null),
    findByCode: jest.fn(
      async (code: string) => Array.from(currencies.values()).find((c) => c.code === code) ?? null,
    ),
    findGlobalDefault: jest.fn(
      async () => Array.from(currencies.values()).find((c) => c.isBase) ?? null,
    ),
    findFirst: jest.fn(async () => Array.from(currencies.values())[0] ?? null),
    findAllOrdered: jest.fn(async () => Array.from(currencies.values())),
    createAndSave: jest.fn(),
    saveCurrency: jest.fn(),
    findRatesByUser: jest.fn(async () => []),
    findRateByUserAndCurrency: jest.fn(async () => null),
    upsertUserRate: jest.fn(),
    findUserBaseCurrencyId: jest.fn(async () => pygId),
  } as unknown as jest.Mocked<CurrencyRepository>;

  const systemAccountService = {
    resolveUniqueAccountName: jest.fn(async (_u: string, desired: string) => desired),
    getOrCreateSystemAccount: jest.fn(async () => accounts.get(capitalAccId)!),
    postDoubleEntry: jest.fn(async (_u: string, params: any) => {
      const txId = nextUuid();
      const buildEntry = (
        accountId: string,
        entryType: 'DEBIT' | 'CREDIT',
        override?: { amount: number; rateAtDate: number },
      ) => {
        const acc = accounts.get(accountId);
        const curr = acc ? currencies.get(acc.currencyId) : undefined;
        const rate = override?.rateAtDate ?? Number(curr?.rateToBase ?? 1);
        const decimals = curr?.decimalPlaces ?? 0;
        const normalizedBase = Number(Number(params.amountBase).toFixed(4));
        const nativeAmount =
          override?.amount !== undefined
            ? Number(override.amount.toFixed(decimals))
            : rate === 1 || rate <= 0
              ? normalizedBase
              : Number((normalizedBase / rate).toFixed(decimals));
        return {
          accountId,
          entryType,
          amount: nativeAmount,
          amountBase: normalizedBase,
          rateAtDate: rate,
        };
      };
      const debitEntry = buildEntry(params.debitAccountId, 'DEBIT', params.entryOverrides?.debit);
      const creditEntry = buildEntry(
        params.creditAccountId,
        'CREDIT',
        params.entryOverrides?.credit,
      );
      const tx: CardLedgerTransactionInput = {
        id: txId,
        userId,
        accountingDate: params.accountingDate,
        description: params.description,
        originModule: params.originModule || 'MANUAL',
        originEntityId: params.originEntityId ?? null,
        entries: [debitEntry, creditEntry],
      };
      transactions.set(txId, tx);
      return {
        transaction: new Transaction(
          txId,
          userId,
          params.accountingDate,
          params.description,
          [],
          undefined,
          params.originModule || 'MANUAL',
          params.originEntityId ?? null,
        ),
        debitEntry,
        creditEntry,
      };
    }),
    postMultiEntry: jest.fn(async (_u: string, params: any) => {
      const txId = nextUuid();
      const entries = params.entries.map((e: any) => {
        const acc = accounts.get(e.accountId);
        const curr = acc ? currencies.get(acc.currencyId) : undefined;
        const rate = Number(curr?.rateToBase ?? 1);
        const decimals = curr?.decimalPlaces ?? 0;
        const normalizedBase = Number(Number(e.amountBase).toFixed(4));
        const nativeAmount =
          rate === 1 || rate <= 0
            ? normalizedBase
            : Number((normalizedBase / rate).toFixed(decimals));
        return {
          accountId: e.accountId,
          entryType: e.entryType,
          amount: nativeAmount,
          amountBase: normalizedBase,
          rateAtDate: rate,
        };
      });
      const tx: CardLedgerTransactionInput = {
        id: txId,
        userId,
        accountingDate: params.accountingDate,
        description: params.description,
        originModule: params.originModule || 'MANUAL',
        originEntityId: params.originEntityId ?? null,
        entries,
      };
      transactions.set(txId, tx);
      return {
        transaction: new Transaction(
          txId,
          userId,
          params.accountingDate,
          params.description,
          [],
          undefined,
          params.originModule || 'MANUAL',
          params.originEntityId ?? null,
        ),
        entries,
      };
    }),
    deleteTransactionWithBalances: jest.fn(async (_u: string, txId: string) => {
      transactions.delete(txId);
    }),
  } as unknown as jest.Mocked<SystemAccountService>;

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
  } as unknown as jest.Mocked<UserCurrencyService>;

  const budgetQuery: jest.Mocked<CreditCardBudgetQueryPort> = {
    loadQ2BudgetOutflowsByPeriod: jest.fn(
      async (_uId: string, _startMonth: string, _monthsCount: number) => ({
        ...q2OutflowsByPeriod,
      }),
    ),
  };

  const reviewPort: jest.Mocked<CreditCardReviewPort> = {
    getCycleOverridePeriod: jest.fn(async (txId: string) => {
      const found = Array.from(cycleOverrides.values()).find((o) => o.transactionId === txId);
      return found?.targetStatementPeriod ?? null;
    }),
    findCardsWithStatementsByLiabilityAccounts: jest.fn(
      async (uId: string, liabilityAccountIds: string[]) => {
        return Array.from(cards.values())
          .filter((c) => c.userId === uId && liabilityAccountIds.includes(c.liabilityAccountId))
          .map((c) => {
            const cardSts: PersistedStatementSnapshot[] = Array.from(statements.values())
              .filter((s) => s.creditCardId === c.id)
              .map((st) => ({
                id: st.id,
                statementPeriod: st.statementPeriod,
                closingDate: String(st.closingDate),
                dueDate: String(st.dueDate),
                nextClosingDate: st.nextClosingDate ? String(st.nextClosingDate) : null,
                nextDueDate: st.nextDueDate ? String(st.nextDueDate) : null,
                minimumPayment: st.minimumPayment !== null ? Number(st.minimumPayment) : null,
                closingCharges: Array.isArray(st.closingChargesJson) ? st.closingChargesJson : [],
                closingChargesTransactionId: st.closingChargesTransactionId || null,
                balanceAdjustmentTransactionId: st.balanceAdjustmentTransactionId || null,
                balanceAdjustmentAmount: 0,
                balanceAdjustmentMeta: st.balanceAdjustmentMetaJson || null,
                closedAt: st.closedAt ? new Date(st.closedAt).toISOString() : null,
                closedByCatchup: Boolean(st.closedByCatchup),
                needsReview: Boolean(st.needsReview),
                lastClosedTotal: st.lastClosedTotal !== null ? Number(st.lastClosedTotal) : null,
              }));
            return {
              id: c.id,
              liabilityAccountId: c.liabilityAccountId,
              openingDate: c.openingDate,
              defaultClosingDay: c.defaultClosingDay,
              defaultDueDay: c.defaultDueDay,
              statements: cardSts,
            };
          });
      },
    ),
    flagStatementsForReview: jest.fn(async (statementIds: string[]) => {
      for (const stId of statementIds) {
        const st = statements.get(stId);
        if (st) {
          st.needsReview = true;
          statements.set(stId, st);
        }
      }
    }),
  };

  const creditCardReadService = new CreditCardReadService(
    creditCardRepository,
    userCurrencyService,
  );

  return {
    userId,
    pygId,
    bankAccId,
    expAccId,
    intExpAccId,
    capitalAccId,
    currencies,
    accounts,
    cards,
    statements,
    plans,
    installments,
    cycleOverrides,
    paymentPlans,
    transactions,
    setQ2Outflows: (map: Record<string, number>) => {
      q2OutflowsByPeriod = map;
    },
    txManager,
    creditCardRepository,
    creditCardReadService,
    accountRepository,
    currencyRepository,
    systemAccountService,
    userCurrencyService,
    budgetQuery,
    reviewPort,
  };
}
