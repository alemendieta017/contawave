import { AccountType } from '@sistema-contable/shared';
import { CreateAccountUseCase } from '@/accounts/application/use-cases/create-account.use-case';
import { AccountsSummaryQueryPort } from '@/accounts/application/ports/accounts-summary-query.port';
import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('CreateAccountUseCase', () => {
  const userId = 'user-1';
  let txManagerMock: { runInTransaction: jest.Mock };
  let accountRepoMock: jest.Mocked<AccountRepository>;
  let summaryQueryMock: jest.Mocked<AccountsSummaryQueryPort>;
  let balanceUpdateMock: { updateBalances: jest.Mock };
  let ensurePeriodMock: { ensurePeriod: jest.Mock };
  let userCurrencyMock: { getUserBaseCurrency: jest.Mock; getRateToBase: jest.Mock };
  let useCase: CreateAccountUseCase;

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    };

    accountRepoMock = {
      findById: jest.fn(),
      findByIdForUpdate: jest.fn(),
      findBySystemRoleForUpdate: jest.fn(),
      findByNameAndTypeForUpdate: jest.fn(),
      findByUser: jest.fn(),
      save: jest.fn(async (acc: Account) => ({ ...acc, id: acc.id ?? 'saved-acc-1' })),
      delete: jest.fn(),
      countJournalEntries: jest.fn(),
      countChildAccounts: jest.fn(),
    };

    summaryQueryMock = {
      listAccountsWithDetails: jest.fn(),
      getSummaryCalculationInputs: jest.fn(),
      getAccountEntrySums: jest.fn(),
      createBalanceTransaction: jest.fn().mockResolvedValue({ transactionId: 'tx-init-1' }),
    };

    balanceUpdateMock = {
      updateBalances: jest.fn().mockResolvedValue(undefined),
    };

    ensurePeriodMock = {
      ensurePeriod: jest.fn().mockResolvedValue({ id: 'p-now' }),
    };

    userCurrencyMock = {
      getUserBaseCurrency: jest.fn().mockResolvedValue({ id: 'cur-pyg', code: 'PYG' }),
      getRateToBase: jest.fn().mockResolvedValue(1),
    };

    useCase = new CreateAccountUseCase(
      txManagerMock as unknown as TransactionManager,
      accountRepoMock,
      summaryQueryMock,
      balanceUpdateMock as unknown as BalanceUpdateService,
      ensurePeriodMock as unknown as EnsurePeriodService,
      userCurrencyMock as unknown as UserCurrencyService,
    );
  });

  it('creates account resolving base currency for zero UUID and forcing isCashOrBank=false for non-ASSET', async () => {
    const saved = await useCase.execute(userId, {
      name: 'Supermercado',
      type: AccountType.EXPENSE,
      currencyId: '00000000-0000-0000-0000-000000000000',
      isCashOrBank: true,
    });

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'SERIALIZABLE',
    });
    expect(userCurrencyMock.getUserBaseCurrency).toHaveBeenCalledWith(userId);
    expect(saved.currencyId).toBe('cur-pyg');
    expect(saved.isCashOrBank).toBe(false);
    expect(summaryQueryMock.createBalanceTransaction).not.toHaveBeenCalled();
  });

  it('throws EntityNotFoundException when parentId does not exist', async () => {
    accountRepoMock.findById.mockResolvedValue(null);

    await expect(
      useCase.execute(userId, {
        name: 'Subcuenta',
        type: AccountType.ASSET,
        currencyId: 'cur-pyg',
        parentId: 'missing-parent',
      }),
    ).rejects.toThrow(EntityNotFoundException);
    expect(accountRepoMock.save).not.toHaveBeenCalled();
  });

  it.each([
    [
      'control account',
      new Account(
        'p-1',
        userId,
        'Tarjetas',
        'LIABILITY',
        'cur-pyg',
        null,
        'ACTIVE',
        false,
        null,
        null,
        true,
        'CREDIT_CARD',
      ),
    ],
    [
      'LOAN controlType',
      new Account(
        'p-2',
        userId,
        'Préstamo',
        'LIABILITY',
        'cur-pyg',
        null,
        'ACTIVE',
        false,
        null,
        null,
        false,
        'LOAN',
      ),
    ],
    [
      'systemRole account',
      new Account(
        'p-3',
        userId,
        'Capital',
        'EQUITY',
        'cur-pyg',
        null,
        'ACTIVE',
        false,
        null,
        'CAPITAL',
      ),
    ],
  ])('throws DomainValidationException when parent is a %s', async (_label, parent) => {
    accountRepoMock.findById.mockResolvedValue(parent);

    await expect(
      useCase.execute(userId, {
        name: 'Subcuenta Inválida',
        type: parent.type,
        currencyId: 'cur-pyg',
        parentId: parent.id!,
      }),
    ).rejects.toThrow(DomainValidationException);
  });

  it.each([
    {
      label: 'positive ASSET initial balance',
      type: AccountType.ASSET,
      initialBalance: 100,
      rate: 7500,
      expectedTargetEntry: 'DEBIT',
      expectedCounterpartEntry: 'CREDIT',
      expectedBase: 750000,
    },
    {
      label: 'negative ASSET initial balance',
      type: AccountType.ASSET,
      initialBalance: -50,
      rate: 1,
      expectedTargetEntry: 'CREDIT',
      expectedCounterpartEntry: 'DEBIT',
      expectedBase: 50,
    },
    {
      label: 'positive LIABILITY initial balance',
      type: AccountType.LIABILITY,
      initialBalance: 200,
      rate: 1,
      expectedTargetEntry: 'CREDIT',
      expectedCounterpartEntry: 'DEBIT',
      expectedBase: 200,
    },
    {
      label: 'negative LIABILITY initial balance',
      type: AccountType.LIABILITY,
      initialBalance: -80,
      rate: 1,
      expectedTargetEntry: 'DEBIT',
      expectedCounterpartEntry: 'CREDIT',
      expectedBase: 80,
    },
  ])(
    'posts balanced initial entry against CAPITAL for $label',
    async ({
      type,
      initialBalance,
      rate,
      expectedTargetEntry,
      expectedCounterpartEntry,
      expectedBase,
    }) => {
      userCurrencyMock.getRateToBase.mockResolvedValue(rate);
      const capitalAcc = new Account('cap-1', userId, 'Capital', 'EQUITY', 'cur-pyg');
      accountRepoMock.findBySystemRoleForUpdate.mockResolvedValue(null);
      accountRepoMock.findByNameAndTypeForUpdate.mockResolvedValue(capitalAcc);

      await useCase.execute(userId, {
        name: 'Cuenta Inicial',
        type,
        currencyId: 'cur-usd',
        isCashOrBank: true,
        initialBalance,
      });

      expect(ensurePeriodMock.ensurePeriod).toHaveBeenCalledWith(
        userId,
        expect.stringMatching(/^\d{4}-\d{2}$/),
      );
      expect(accountRepoMock.findBySystemRoleForUpdate).toHaveBeenCalledWith(userId, 'CAPITAL');
      expect(accountRepoMock.findByNameAndTypeForUpdate).toHaveBeenCalledWith(
        userId,
        'Capital',
        'EQUITY',
      );
      expect(summaryQueryMock.createBalanceTransaction).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          description: 'Saldo inicial: Cuenta Inicial',
          entries: [
            {
              accountId: 'saved-acc-1',
              entryType: expectedTargetEntry,
              amount: Math.abs(initialBalance),
              amountBase: expectedBase,
              rateAtDate: rate,
            },
            {
              accountId: 'cap-1',
              entryType: expectedCounterpartEntry,
              amount: Math.abs(initialBalance),
              amountBase: expectedBase,
              rateAtDate: rate,
            },
          ],
        }),
      );
      expect(balanceUpdateMock.updateBalances).toHaveBeenCalledWith(
        userId,
        expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        [
          {
            accountId: 'saved-acc-1',
            debitDiff: expectedTargetEntry === 'DEBIT' ? expectedBase : 0,
            creditDiff: expectedTargetEntry === 'CREDIT' ? expectedBase : 0,
          },
          {
            accountId: 'cap-1',
            debitDiff: expectedCounterpartEntry === 'DEBIT' ? expectedBase : 0,
            creditDiff: expectedCounterpartEntry === 'CREDIT' ? expectedBase : 0,
          },
        ],
      );
    },
  );
});
