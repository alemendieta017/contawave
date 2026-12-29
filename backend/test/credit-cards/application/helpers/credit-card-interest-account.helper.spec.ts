import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { getOrCreateDefaultInterestExpenseAccount } from '@/credit-cards/application/helpers/credit-card-interest-account.helper';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('getOrCreateDefaultInterestExpenseAccount', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const baseCurrencyId = '22222222-2222-4222-8222-222222222222';

  const makeRepo = (accounts: Account[]): jest.Mocked<AccountRepository> => ({
    findById: jest.fn(),
    findByIdForUpdate: jest.fn(),
    findBySystemRoleForUpdate: jest.fn(),
    findByNameAndTypeForUpdate: jest.fn(),
    findByUser: jest.fn().mockResolvedValue(accounts),
    save: jest.fn(
      async (acc: Account) =>
        new Account(
          acc.id ?? 'new-int-acc',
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
        ),
    ),
    delete: jest.fn(),
    countJournalEntries: jest.fn(),
    countChildAccounts: jest.fn(),
  });

  it('returns existing active EXPENSE account matching preferred name', async () => {
    const preferred = new Account(
      'acc-pref',
      userId,
      'Intereses y Cargos Financieros',
      'EXPENSE',
      baseCurrencyId,
    );
    const other = new Account('acc-other', userId, 'Intereses', 'EXPENSE', baseCurrencyId);
    const repo = makeRepo([other, preferred]);

    const result = await getOrCreateDefaultInterestExpenseAccount(repo, userId, baseCurrencyId);

    expect(result.id).toBe('acc-pref');
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('falls back to partial interest name match and ignores inactive/control/cash accounts', async () => {
    const inactive = new Account(
      'acc-inact',
      userId,
      'Intereses y Cargos Financieros',
      'EXPENSE',
      baseCurrencyId,
      null,
      'INACTIVE',
    );
    const partial = new Account(
      'acc-part',
      userId,
      'Gastos por Interés Tarjeta',
      'EXPENSE',
      baseCurrencyId,
    );
    const repo = makeRepo([inactive, partial]);

    const result = await getOrCreateDefaultInterestExpenseAccount(repo, userId, baseCurrencyId);

    expect(result.id).toBe('acc-part');
    expect(repo.save).not.toHaveBeenCalled();
  });

  it('creates default "Intereses y Cargos Financieros" expense account when none exists', async () => {
    const repo = makeRepo([
      new Account('acc-food', userId, 'Alimentación', 'EXPENSE', baseCurrencyId),
    ]);

    const result = await getOrCreateDefaultInterestExpenseAccount(repo, userId, baseCurrencyId);

    expect(repo.save).toHaveBeenCalledWith(
      expect.objectContaining({
        userId,
        name: 'Intereses y Cargos Financieros',
        type: 'EXPENSE',
        currencyId: baseCurrencyId,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
      }),
    );
    expect(result.name).toBe('Intereses y Cargos Financieros');
  });

  it('throws DomainValidationException if baseCurrencyId is missing when creation is required', async () => {
    const repo = makeRepo([]);

    await expect(getOrCreateDefaultInterestExpenseAccount(repo, userId, '')).rejects.toThrow(
      DomainValidationException,
    );
    expect(repo.save).not.toHaveBeenCalled();
  });
});
