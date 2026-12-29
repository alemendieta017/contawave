import { getAccountCapabilities, TransactionOriginModule } from '@sistema-contable/shared';
import { DomainValidationException } from '../../shared/domain/exceptions/domain.exception';
import { Account, Transaction } from '../domain/ledger.model';
import { LedgerRepository } from '../domain/repositories/ledger.repository';

export function getOriginModuleLabel(originModule?: TransactionOriginModule | null): string {
  switch (originModule) {
    case 'COMMITMENT':
      return 'Pagos y Cobros';
    case 'LOAN':
      return 'Préstamos';
    case 'CREDIT_CARD':
      return 'Tarjetas de Crédito';
    case 'BALANCE_ADJUSTMENT':
      return 'Ajuste de Saldo';
    default:
      return 'su módulo de origen';
  }
}

export function isControlAccount(
  account: Pick<Account, 'isControlAccount' | 'systemRole'>,
): boolean {
  return (
    Boolean(account.isControlAccount) ||
    account.systemRole === 'ACCOUNTS_RECEIVABLE' ||
    account.systemRole === 'ACCOUNTS_PAYABLE'
  );
}

export function assertAccountOperableForManualEntry(
  account: Pick<
    Account,
    'id' | 'name' | 'status' | 'systemRole' | 'isControlAccount' | 'controlType'
  >,
): void {
  if (account.status === 'INACTIVE') {
    throw new DomainValidationException(`Account ${account.name} is inactive`);
  }

  if (account.systemRole === 'NET_INCOME') {
    throw new DomainValidationException(
      'System account NET_INCOME is non-operable for manual journal entries',
    );
  }

  const capabilities = getAccountCapabilities(account);
  if (!capabilities.allowManualEntry) {
    throw new DomainValidationException(
      `La cuenta "${account.name}" es una cuenta de control gestionada por su módulo especializado y no admite asientos manuales directos.`,
    );
  }
}

export async function assertTransactionMutationAllowed(
  ledgerRepository: LedgerRepository,
  tx: Pick<Transaction, 'id' | 'originModule'>,
): Promise<void> {
  if (tx.originModule && tx.originModule !== 'MANUAL' && tx.originModule !== 'BALANCE_ADJUSTMENT') {
    const label = getOriginModuleLabel(tx.originModule);
    throw new DomainValidationException(
      `Esta transacción pertenece al módulo de ${label} y solo puede gestionarse desde allí.`,
    );
  }

  // Defensive check against subledger tables in case of legacy/untagged rows
  if (tx.id) {
    const linkedOrigin = await ledgerRepository.hasSubledgerLink(tx.id);
    if (linkedOrigin) {
      const label = getOriginModuleLabel(linkedOrigin);
      throw new DomainValidationException(
        `Esta transacción pertenece al módulo de ${label} y solo puede gestionarse desde allí.`,
      );
    }
  }
}
