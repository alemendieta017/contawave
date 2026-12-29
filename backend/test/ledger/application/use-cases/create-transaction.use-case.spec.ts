import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { CreateTransactionUseCase } from '@/ledger/application/use-cases/create-transaction.use-case';
import { CreditCardReviewPort } from '@/ledger/application/ports/credit-card-review.port';
import { Account, JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('CreateTransactionUseCase', () => {
  const userId = 'user-1';
  let txManagerMock: { runInTransaction: jest.Mock };
  let ledgerRepoMock: jest.Mocked<LedgerRepository>;
  let ccReviewPortMock: jest.Mocked<CreditCardReviewPort>;
  let balanceUpdateMock: { updateBalances: jest.Mock };
  let ensurePeriodMock: { ensurePeriod: jest.Mock };
  let userCurrencyMock: { getRateMapForUser: jest.Mock };
  let useCase: CreateTransactionUseCase;

  const cashAccount = new Account(
    'acc-cash',
    userId,
    'Banco',
    'ASSET',
    'cur-pyg',
    null,
    'ACTIVE',
    null,
    null,
    true,
  );
  const usdExpenseAccount = new Account(
    'acc-exp',
    userId,
    'Software USD',
    'EXPENSE',
    'cur-usd',
    null,
    'ACTIVE',
  );
  const ccLiabilityAccount = new Account(
    'acc-cc',
    userId,
    'Visa Itaú',
    'LIABILITY',
    'cur-pyg',
    null,
    'ACTIVE',
    null,
    null,
    false,
    true,
    'CREDIT_CARD',
  );

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    ledgerRepoMock = {
      saveTransaction: jest.fn(async (tx: Transaction) => {
        const entries = tx.entries.map(
          (e, i) =>
            new JournalEntry(
              `je-${i + 1}`,
              e.accountId,
              e.entryType,
              e.amount,
              e.amountBase,
              e.rateAtDate,
            ),
        );
        return new Transaction('tx-saved-1', tx.userId, tx.accountingDate, tx.description, entries);
      }),
      findTransactionById: jest.fn(),
      deleteTransaction: jest.fn(),
      rebuildTransactionEntries: jest.fn(),
      findAccountForUpdate: jest.fn(),
      findAccountsByIds: jest.fn(),
      findAccountBySystemRoleForUpdate: jest.fn(),
      findAccountByNameForUpdate: jest.fn(),
      findAccountsByUser: jest.fn(),
      createAccount: jest.fn(),
      saveAccount: jest.fn(),
      getCurrencyDecimalPlaces: jest.fn(),
      hasSubledgerLink: jest.fn(),
    };

    ccReviewPortMock = {
      getCycleOverridePeriod: jest.fn(),
      findCardsWithStatementsByLiabilityAccounts: jest.fn().mockResolvedValue([]),
      flagStatementsForReview: jest.fn(),
    };

    balanceUpdateMock = { updateBalances: jest.fn().mockResolvedValue(undefined) };
    ensurePeriodMock = { ensurePeriod: jest.fn().mockResolvedValue({ id: 'p-1' }) };
    userCurrencyMock = {
      getRateMapForUser: jest.fn().mockResolvedValue(
        new Map([
          ['cur-pyg', 1],
          ['cur-usd', 7500],
        ]),
      ),
    };

    useCase = new CreateTransactionUseCase(
      txManagerMock as unknown as TransactionManager,
      ledgerRepoMock,
      ccReviewPortMock,
      balanceUpdateMock as unknown as BalanceUpdateService,
      ensurePeriodMock as unknown as EnsurePeriodService,
      userCurrencyMock as unknown as UserCurrencyService,
    );
  });

  it('throws DomainValidationException when fewer than 2 entries are provided', async () => {
    await expect(
      useCase.execute(userId, {
        accountingDate: '2026-08-15',
        description: 'Single entry',
        entries: [{ accountId: 'acc-cash', entryType: 'DEBIT', amount: 100 }],
      }),
    ).rejects.toThrow(DomainValidationException);
    expect(txManagerMock.runInTransaction).not.toHaveBeenCalled();
  });

  it('throws EntityNotFoundException when an entry account does not exist', async () => {
    ledgerRepoMock.findAccountForUpdate.mockResolvedValue(null);

    await expect(
      useCase.execute(userId, {
        accountingDate: '2026-08-15',
        description: 'Missing account',
        entries: [
          { accountId: 'missing', entryType: 'DEBIT', amount: 100 },
          { accountId: 'acc-cash', entryType: 'CREDIT', amount: 100 },
        ],
      }),
    ).rejects.toThrow(EntityNotFoundException);
  });

  it('rejects inactive or non-operable control accounts', async () => {
    const inactive = new Account(
      'acc-inact',
      userId,
      'Old Bank',
      'ASSET',
      'cur-pyg',
      null,
      'INACTIVE',
    );
    ledgerRepoMock.findAccountForUpdate.mockResolvedValue(inactive);

    await expect(
      useCase.execute(userId, {
        accountingDate: '2026-08-15',
        description: 'Inactive',
        entries: [
          { accountId: 'acc-inact', entryType: 'DEBIT', amount: 100 },
          { accountId: 'acc-cash', entryType: 'CREDIT', amount: 100 },
        ],
      }),
    ).rejects.toThrow(DomainValidationException);
  });

  it('rejects unbalanced multi-currency transactions', async () => {
    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id) =>
      id === 'acc-exp' ? usdExpenseAccount : cashAccount,
    );

    await expect(
      useCase.execute(userId, {
        accountingDate: '2026-08-15',
        description: 'Unbalanced USD vs PYG',
        entries: [
          { accountId: 'acc-exp', entryType: 'DEBIT', amount: 10 }, // 75000 base
          { accountId: 'acc-cash', entryType: 'CREDIT', amount: 50000 }, // 50000 base
        ],
      }),
    ).rejects.toThrow(DomainValidationException);
    expect(ledgerRepoMock.saveTransaction).not.toHaveBeenCalled();
  });

  it('creates balanced multi-currency transaction, ensures period, updates balances, and skips CC query when no card account is involved', async () => {
    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id) =>
      id === 'acc-exp' ? usdExpenseAccount : cashAccount,
    );

    const result = await useCase.execute(userId, {
      accountingDate: '2026-08-15',
      description: 'Suscripción',
      entries: [
        { accountId: 'acc-exp', entryType: 'DEBIT', amount: 10 },
        { accountId: 'acc-cash', entryType: 'CREDIT', amount: 75000 },
      ],
    });

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'SERIALIZABLE',
    });
    expect(ensurePeriodMock.ensurePeriod).toHaveBeenCalledWith(userId, '2026-08');
    expect(balanceUpdateMock.updateBalances).toHaveBeenCalledWith(userId, '2026-08-15', [
      { accountId: 'acc-exp', debitDiff: 75000, creditDiff: 0 },
      { accountId: 'acc-cash', debitDiff: 0, creditDiff: 75000 },
    ]);
    expect(ccReviewPortMock.findCardsWithStatementsByLiabilityAccounts).not.toHaveBeenCalled();
    expect(result).toEqual({
      id: 'tx-saved-1',
      accountingDate: '2026-08-15',
      description: 'Suscripción',
      entries: [
        {
          id: 'je-1',
          accountId: 'acc-exp',
          entryType: 'DEBIT',
          amount: 10,
          amountBase: 75000,
          rateAtDate: 7500,
        },
        {
          id: 'je-2',
          accountId: 'acc-cash',
          entryType: 'CREDIT',
          amount: 75000,
          amountBase: 75000,
          rateAtDate: 1,
        },
      ],
    });
  });

  it('triggers credit card statement review check when a CREDIT_CARD account is used', async () => {
    const expPyg = new Account('acc-exp-pyg', userId, 'Alimentos', 'EXPENSE', 'cur-pyg');
    ledgerRepoMock.findAccountForUpdate.mockImplementation(async (id) =>
      id === 'acc-cc' ? ccLiabilityAccount : expPyg,
    );

    await useCase.execute(userId, {
      accountingDate: '2026-08-15',
      description: 'Compra con tarjeta',
      entries: [
        { accountId: 'acc-exp-pyg', entryType: 'DEBIT', amount: 120000 },
        { accountId: 'acc-cc', entryType: 'CREDIT', amount: 120000 },
      ],
    });

    expect(ccReviewPortMock.findCardsWithStatementsByLiabilityAccounts).toHaveBeenCalledWith(
      userId,
      ['acc-cc'],
    );
  });
});
