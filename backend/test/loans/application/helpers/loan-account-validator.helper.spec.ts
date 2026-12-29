import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import {
  validateExpenseLoanAccount,
  validateLiquidLoanAccount,
} from '@/loans/application/helpers/loan-account-validator.helper';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('loan-account-validator.helper', () => {
  const mockRepo = () =>
    ({
      findById: jest.fn(),
    }) as unknown as jest.Mocked<AccountRepository>;

  it('validates active liquid account', async () => {
    const repo = mockRepo();
    const account = {
      id: 'acc-1',
      name: 'Banco',
      type: 'ASSET',
      status: 'ACTIVE',
      isCashOrBank: true,
      isControlAccount: false,
    } as unknown as Account;
    repo.findById.mockResolvedValue(account);

    await expect(validateLiquidLoanAccount(repo, 'u-1', 'acc-1', 'Cuenta de pago')).resolves.toBe(
      account,
    );
  });

  it('rejects missing or inactive liquid account', async () => {
    const repo = mockRepo();
    repo.findById.mockResolvedValue(null);
    await expect(validateLiquidLoanAccount(repo, 'u-1', 'acc-1', 'Cuenta de pago')).rejects.toThrow(
      EntityNotFoundException,
    );

    repo.findById.mockResolvedValue({
      id: 'acc-1',
      name: 'Banco',
      status: 'INACTIVE',
      isCashOrBank: true,
    } as unknown as Account);
    await expect(validateLiquidLoanAccount(repo, 'u-1', 'acc-1', 'Cuenta de pago')).rejects.toThrow(
      DomainValidationException,
    );
  });

  it('validates operable expense account and rejects non-expense', async () => {
    const repo = mockRepo();
    const expense = {
      id: 'exp-1',
      name: 'Intereses',
      type: 'EXPENSE',
      status: 'ACTIVE',
      isCashOrBank: false,
      isControlAccount: false,
    } as unknown as Account;
    repo.findById.mockResolvedValue(expense);

    await expect(validateExpenseLoanAccount(repo, 'u-1', 'exp-1')).resolves.toBe(expense);

    repo.findById.mockResolvedValue({
      ...expense,
      type: 'INCOME',
    } as unknown as Account);
    await expect(validateExpenseLoanAccount(repo, 'u-1', 'exp-1')).rejects.toThrow(
      DomainValidationException,
    );
  });
});
