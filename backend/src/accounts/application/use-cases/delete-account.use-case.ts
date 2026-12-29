import { Injectable } from '@nestjs/common';
import { getAccountCapabilities } from '@sistema-contable/shared';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { AccountRepository } from '../../domain/repositories/account.repository';

@Injectable()
export class DeleteAccountUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly accountRepository: AccountRepository,
  ) {}

  async execute(userId: string, accountId: string) {
    return this.txManager.runInTransaction(
      async () => {
        const account = await this.accountRepository.findById(accountId, userId);

        if (!account) {
          throw new EntityNotFoundException(`Account with ID ${accountId} not found`);
        }

        const capabilities = getAccountCapabilities(account);
        if (account.controlType === 'CREDIT_CARD') {
          throw new DomainValidationException(
            'Esta cuenta pertenece a una tarjeta de crédito y debe eliminarse desde el módulo Tarjetas de Crédito.',
          );
        }
        if (
          !capabilities.allowDirectManagement ||
          account.isControlAccount ||
          account.controlType === 'LOAN'
        ) {
          throw new DomainValidationException(
            'No se puede eliminar manualmente una cuenta de control vinculada a un módulo especializado.',
          );
        }

        const [entriesCount, childrenCount] = await Promise.all([
          this.accountRepository.countJournalEntries(accountId),
          this.accountRepository.countChildAccounts(accountId),
        ]);

        if (entriesCount > 0) {
          throw new DomainValidationException(
            'Cannot delete account with existing transactions. Deactivate the account instead.',
          );
        }

        if (childrenCount > 0) {
          throw new DomainValidationException(
            'Cannot delete account because it contains sub-accounts. Please reassign or delete sub-accounts first.',
          );
        }

        await this.accountRepository.delete(accountId);
        return { success: true, action: 'DELETED' };
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
