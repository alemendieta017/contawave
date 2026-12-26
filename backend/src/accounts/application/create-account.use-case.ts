import { Injectable } from '@nestjs/common';
import { CreateAccountRequest } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { BalanceUpdateService } from '../../periods/application/balance-update.service';
import { EnsurePeriodService } from '../../periods/application/ensure-period.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { Account } from '../domain/account.model';
import { AccountRepository } from '../domain/repositories/account.repository';
import { AccountsSummaryQueryPort } from './ports/accounts-summary-query.port';

@Injectable()
export class CreateAccountUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly accountRepository: AccountRepository,
    private readonly accountsSummaryQuery: AccountsSummaryQueryPort,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(userId: string, dto: CreateAccountRequest): Promise<Account> {
    return this.txManager.runInTransaction(
      async () => {
        let currencyId = dto.currencyId;
        if (!currencyId || currencyId === '00000000-0000-0000-0000-000000000000') {
          const currency = await this.userCurrencyService.getUserBaseCurrency(userId);
          currencyId = currency.id;
        }

        if (dto.parentId) {
          const parent = await this.accountRepository.findById(dto.parentId, userId);
          if (!parent) {
            throw new EntityNotFoundException(`Parent account with ID ${dto.parentId} not found`);
          }
          if (parent.isControlAccount || parent.controlType === 'LOAN' || parent.systemRole) {
            throw new DomainValidationException(
              'No se pueden crear subcuentas bajo una cuenta de control o reservada del sistema.',
            );
          }
        }

        const account = new Account(
          undefined,
          userId,
          dto.name,
          dto.type,
          currencyId,
          dto.parentId ?? null,
          'ACTIVE',
          dto.type === 'ASSET' ? Boolean(dto.isCashOrBank) : false,
          dto.metadata ?? null,
          dto.systemRole ?? null,
          false,
          null,
        );
        const savedAccount = await this.accountRepository.save(account);

        if (dto.initialBalance && dto.initialBalance !== 0) {
          const initialAmt = Number(dto.initialBalance);
          const absAmt = Math.abs(initialAmt);
          const rateAtDate = await this.userCurrencyService.getRateToBase(userId, currencyId);
          const amountBase = Number((absAmt * rateAtDate).toFixed(4));
          const today = new Date().toISOString().substring(0, 10);

          await this.ensurePeriodService.ensurePeriod(userId, today.substring(0, 7));

          let capitalAccount = await this.accountRepository.findBySystemRoleForUpdate(
            userId,
            'CAPITAL',
          );
          if (!capitalAccount) {
            capitalAccount = await this.accountRepository.findByNameAndTypeForUpdate(
              userId,
              'Capital',
              'EQUITY',
            );
          }

          if (capitalAccount && capitalAccount.id && savedAccount.id) {
            const isDebitNature = savedAccount.type === 'ASSET' || savedAccount.type === 'EXPENSE';
            let targetEntryType: 'DEBIT' | 'CREDIT';
            let counterpartEntryType: 'DEBIT' | 'CREDIT';

            if (isDebitNature) {
              if (initialAmt > 0) {
                targetEntryType = 'DEBIT';
                counterpartEntryType = 'CREDIT';
              } else {
                targetEntryType = 'CREDIT';
                counterpartEntryType = 'DEBIT';
              }
            } else {
              if (initialAmt > 0) {
                targetEntryType = 'CREDIT';
                counterpartEntryType = 'DEBIT';
              } else {
                targetEntryType = 'DEBIT';
                counterpartEntryType = 'CREDIT';
              }
            }

            await this.accountsSummaryQuery.createBalanceTransaction({
              userId,
              accountingDate: today,
              description: `Saldo inicial: ${savedAccount.name}`,
              entries: [
                {
                  accountId: savedAccount.id,
                  entryType: targetEntryType,
                  amount: absAmt,
                  amountBase,
                  rateAtDate,
                },
                {
                  accountId: capitalAccount.id,
                  entryType: counterpartEntryType,
                  amount: absAmt,
                  amountBase,
                  rateAtDate,
                },
              ],
            });

            const balanceChanges = [
              {
                accountId: savedAccount.id,
                debitDiff: targetEntryType === 'DEBIT' ? amountBase : 0,
                creditDiff: targetEntryType === 'CREDIT' ? amountBase : 0,
              },
              {
                accountId: capitalAccount.id,
                debitDiff: counterpartEntryType === 'DEBIT' ? amountBase : 0,
                creditDiff: counterpartEntryType === 'CREDIT' ? amountBase : 0,
              },
            ];

            await this.balanceUpdateService.updateBalances(userId, today, balanceChanges);
          }
        }

        return savedAccount;
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
