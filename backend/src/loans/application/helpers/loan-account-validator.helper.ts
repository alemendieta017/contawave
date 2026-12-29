import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { isControlAccount } from '../../../ledger/application/helpers/transaction-guards.helper';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';

export async function validateLiquidLoanAccount(
  accountRepository: AccountRepository,
  userId: string,
  accountId: string,
  label: string,
): Promise<Account> {
  const account = await accountRepository.findById(accountId, userId);
  if (!account) {
    throw new EntityNotFoundException(`${label} no encontrada`);
  }
  if (account.status === 'INACTIVE') {
    throw new DomainValidationException(`La cuenta "${account.name}" está inactiva`);
  }
  if (isControlAccount(account) || !account.isCashOrBank) {
    throw new DomainValidationException(
      `La cuenta "${account.name}" debe ser una cuenta líquida (efectivo o banco)`,
    );
  }
  return account;
}

export async function validateExpenseLoanAccount(
  accountRepository: AccountRepository,
  userId: string,
  accountId: string,
): Promise<Account> {
  const account = await accountRepository.findById(accountId, userId);
  if (!account) {
    throw new EntityNotFoundException(`Categoría de gasto con ID ${accountId} no encontrada`);
  }
  if (account.status === 'INACTIVE') {
    throw new DomainValidationException(`La categoría "${account.name}" está inactiva`);
  }
  if (account.type !== 'EXPENSE' || account.isCashOrBank || isControlAccount(account)) {
    throw new DomainValidationException(
      `La cuenta "${account.name}" debe ser una categoría de Gasto operable`,
    );
  }
  return account;
}
