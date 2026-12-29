import { Injectable } from '@nestjs/common';
import { getAccountCapabilities, UpdateAccountRequest } from '@sistema-contable/shared';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { AccountRepository } from '../../domain/repositories/account.repository';

@Injectable()
export class UpdateAccountUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly accountRepository: AccountRepository,
  ) {}

  async execute(
    userId: string,
    accountId: string,
    dto: Omit<UpdateAccountRequest, 'status'> & { status?: 'ACTIVE' | 'INACTIVE' },
  ): Promise<{ success: boolean }> {
    return this.txManager.runInTransaction(async () => {
      const account = await this.accountRepository.findById(accountId, userId);

      if (!account) {
        throw new EntityNotFoundException(`Account with ID ${accountId} not found`);
      }

      const capabilities = getAccountCapabilities(account);
      if (account.controlType === 'CREDIT_CARD') {
        throw new DomainValidationException(
          'Esta cuenta pertenece a una tarjeta de crédito y debe gestionarse desde el módulo Tarjetas de Crédito.',
        );
      }
      if (
        !capabilities.allowDirectManagement ||
        account.isControlAccount ||
        account.controlType === 'LOAN'
      ) {
        throw new DomainValidationException(
          'No se puede modificar ni desactivar manualmente una cuenta de control vinculada a un módulo especializado.',
        );
      }

      if (dto.isCashOrBank !== undefined && dto.isCashOrBank !== account.isCashOrBank) {
        const entryCount = await this.accountRepository.countJournalEntries(accountId);

        if (entryCount > 0) {
          throw new DomainValidationException(
            'Cannot change the Cash/Bank flag of an account that already has transactions associated',
          );
        }

        account.isCashOrBank = dto.isCashOrBank;
      }

      if (dto.name !== undefined) {
        account.name = dto.name;
      }

      if (dto.status !== undefined) {
        account.status = dto.status;
      }

      await this.accountRepository.save(account);

      return { success: true };
    });
  }
}
