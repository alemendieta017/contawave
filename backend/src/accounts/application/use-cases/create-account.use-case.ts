import { Injectable } from '@nestjs/common';
import { CreateAccountRequest } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { BalanceUpdateService } from '../../../periods/application/services/balance-update.service';
import { EnsurePeriodService } from '../../../periods/application/services/ensure-period.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { Account } from '../../domain/models/account.model';
import { AccountRepository } from '../../domain/repositories/account.repository';
import { AccountsSummaryQueryPort } from '../ports/accounts-summary-query.port';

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
        const currencyId = await this.resolveCurrencyId(userId, dto.currencyId);
        await this.assertValidParent(userId, dto.parentId);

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
          await this.postInitialBalance(userId, savedAccount, currencyId, dto.initialBalance);
        }

        return savedAccount;
      },
      { isolation: 'SERIALIZABLE' },
    );
  }

  private async resolveCurrencyId(userId: string, currencyId?: string): Promise<string> {
    if (!currencyId || currencyId === '00000000-0000-0000-0000-000000000000') {
      const currency = await this.userCurrencyService.getUserBaseCurrency(userId);
      return currency.id;
    }
    return currencyId;
  }

  private async assertValidParent(userId: string, parentId?: string | null): Promise<void> {
    if (!parentId) {
      return;
    }
    const parent = await this.accountRepository.findById(parentId, userId);
    if (!parent) {
      throw new EntityNotFoundException(`Parent account with ID ${parentId} not found`);
    }
    if (parent.isControlAccount || parent.controlType === 'LOAN' || parent.systemRole) {
      throw new DomainValidationException(
        'No se pueden crear subcuentas bajo una cuenta de control o reservada del sistema.',
      );
    }
  }

  private async findCapitalAccount(userId: string): Promise<Account | null> {
    const byRole = await this.accountRepository.findBySystemRoleForUpdate(userId, 'CAPITAL');
    if (byRole) {
      return byRole;
    }
    return this.accountRepository.findByNameAndTypeForUpdate(userId, 'Capital', 'EQUITY');
  }

  private async postInitialBalance(
    userId: string,
    savedAccount: Account,
    currencyId: string,
    rawInitialBalance: number,
  ): Promise<void> {
    const initialAmt = Number(rawInitialBalance);
    const absAmt = Math.abs(initialAmt);
    const rateAtDate = await this.userCurrencyService.getRateToBase(userId, currencyId);
    const amountBase = Number((absAmt * rateAtDate).toFixed(4));
    const today = new Date().toISOString().substring(0, 10);

    await this.ensurePeriodService.ensurePeriod(userId, today.substring(0, 7));

    const capitalAccount = await this.findCapitalAccount(userId);
    if (!capitalAccount?.id || !savedAccount.id) {
      return;
    }

    const isDebitNature = savedAccount.type === 'ASSET' || savedAccount.type === 'EXPENSE';
    const isDebitTarget = isDebitNature ? initialAmt > 0 : initialAmt <= 0;
    const targetEntryType: 'DEBIT' | 'CREDIT' = isDebitTarget ? 'DEBIT' : 'CREDIT';
    const counterpartEntryType: 'DEBIT' | 'CREDIT' = isDebitTarget ? 'CREDIT' : 'DEBIT';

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

    await this.balanceUpdateService.updateBalances(userId, today, [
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
    ]);
  }
}
