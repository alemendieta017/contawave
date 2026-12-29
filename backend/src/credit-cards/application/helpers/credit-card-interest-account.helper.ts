import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';

export async function getOrCreateDefaultInterestExpenseAccount(
  accountRepository: AccountRepository,
  userId: string,
  baseCurrencyId: string,
): Promise<Account> {
  const userAccounts = (await accountRepository.findByUser(userId, 'ACTIVE')) || [];
  const activeExpenses = userAccounts.filter(
    (a) => a.status === 'ACTIVE' && a.type === 'EXPENSE' && !a.isCashOrBank && !a.isControlAccount,
  );

  const preferred =
    activeExpenses.find((a) => a.name.trim().toLowerCase() === 'intereses y cargos financieros') ||
    activeExpenses.find((a) => a.name.toLowerCase().includes('intereses y cargos')) ||
    activeExpenses.find((a) => a.name.toLowerCase().includes('interés')) ||
    activeExpenses.find((a) => a.name.toLowerCase().includes('interes'));

  if (preferred) {
    return preferred;
  }

  if (!baseCurrencyId) {
    throw new DomainValidationException(
      'No existe una moneda base configurada para crear la categoría de intereses.',
    );
  }

  const created = new Account(
    undefined,
    userId,
    'Intereses y Cargos Financieros',
    'EXPENSE',
    baseCurrencyId,
    null,
    'ACTIVE',
    false,
    null,
    null,
    false,
    null,
  );

  return accountRepository.save(created);
}
