import { Injectable } from '@nestjs/common';
import { AdjustAccountBalanceRequest, getAccountCapabilities } from '@sistema-contable/shared';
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

type AccountWithId = Account & { id: string };

function resolveEntryDirections(
  isDebitNature: boolean,
  delta: number,
): { targetEntryType: 'DEBIT' | 'CREDIT'; counterpartEntryType: 'DEBIT' | 'CREDIT' } {
  const isDebitTarget = isDebitNature ? delta > 0 : delta <= 0;
  return isDebitTarget
    ? { targetEntryType: 'DEBIT', counterpartEntryType: 'CREDIT' }
    : { targetEntryType: 'CREDIT', counterpartEntryType: 'DEBIT' };
}

function resolveExpectedCategoryType(isAsset: boolean, delta: number): 'INCOME' | 'EXPENSE' {
  if (isAsset) {
    return delta > 0 ? 'INCOME' : 'EXPENSE';
  }
  return delta > 0 ? 'EXPENSE' : 'INCOME';
}

@Injectable()
export class AdjustAccountBalanceUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly accountRepository: AccountRepository,
    private readonly accountsSummaryQuery: AccountsSummaryQueryPort,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(userId: string, accountId: string, dto: AdjustAccountBalanceRequest) {
    return this.txManager.runInTransaction(
      async () => {
        const account = this.assertAccountAdjustable(
          await this.accountRepository.findByIdForUpdate(accountId, userId),
          accountId,
        );

        const { debits, credits } = await this.accountsSummaryQuery.getAccountEntrySums(
          userId,
          accountId,
        );

        const isDebitNature = account.type === 'ASSET' || account.type === 'EXPENSE';
        const currentBalance = Number(
          (isDebitNature ? debits - credits : credits - debits).toFixed(4),
        );

        const delta = Number((dto.targetBalance - currentBalance).toFixed(4));
        if (Math.abs(delta) < 0.0001) {
          return {
            success: true,
            message: 'El saldo ya es igual al saldo deseado.',
            delta: 0,
            currentBalance,
            targetBalance: dto.targetBalance,
            transactionId: null,
          };
        }

        const absDelta = Math.abs(delta);
        const rateAtDate = await this.userCurrencyService.getRateToBase(userId, account.currencyId);
        const amountBase = Number((absDelta * rateAtDate).toFixed(4));

        const today = new Date().toISOString().substring(0, 10);
        await this.ensurePeriodService.ensurePeriod(userId, today.substring(0, 7));

        const counterpartAccount = await this.resolveCounterpartAccount(
          userId,
          account,
          dto,
          delta,
        );
        const { targetEntryType, counterpartEntryType } = resolveEntryDirections(
          isDebitNature,
          delta,
        );

        const description = dto.description?.trim() || `Ajuste de saldo: ${account.name}`;

        const { transactionId } = await this.accountsSummaryQuery.createBalanceTransaction({
          userId,
          accountingDate: today,
          description,
          entries: [
            {
              accountId: account.id,
              entryType: targetEntryType,
              amount: absDelta,
              amountBase,
              rateAtDate,
            },
            {
              accountId: counterpartAccount.id,
              entryType: counterpartEntryType,
              amount: absDelta,
              amountBase,
              rateAtDate,
            },
          ],
        });

        const balanceChanges = [
          {
            accountId: account.id,
            debitDiff: targetEntryType === 'DEBIT' ? amountBase : 0,
            creditDiff: targetEntryType === 'CREDIT' ? amountBase : 0,
          },
          {
            accountId: counterpartAccount.id,
            debitDiff: counterpartEntryType === 'DEBIT' ? amountBase : 0,
            creditDiff: counterpartEntryType === 'CREDIT' ? amountBase : 0,
          },
        ];

        await this.balanceUpdateService.updateBalances(userId, today, balanceChanges);

        return {
          success: true,
          message: 'Saldo ajustado exitosamente.',
          delta,
          currentBalance,
          targetBalance: dto.targetBalance,
          transactionId,
        };
      },
      { isolation: 'SERIALIZABLE' },
    );
  }

  private assertAccountAdjustable(account: Account | null, accountId: string): AccountWithId {
    if (!account || !account.id) {
      throw new EntityNotFoundException(`Account with ID ${accountId} not found`);
    }

    if (account.status === 'INACTIVE') {
      throw new DomainValidationException(
        `Account ${account.name} is inactive and cannot be adjusted`,
      );
    }

    if (account.controlType === 'CREDIT_CARD') {
      throw new DomainValidationException(
        `La cuenta "${account.name}" pertenece a una tarjeta de crédito. Editá su saldo desde Tarjetas de Crédito.`,
      );
    }

    if (
      !getAccountCapabilities(account).allowManualBalanceAdjustment ||
      account.isControlAccount ||
      account.systemRole
    ) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" es una cuenta de sistema o control y no admite ajuste manual de saldo.`,
      );
    }

    return account as AccountWithId;
  }

  private async resolveCounterpartAccount(
    userId: string,
    account: AccountWithId,
    dto: AdjustAccountBalanceRequest,
    delta: number,
  ): Promise<AccountWithId> {
    if (dto.adjustmentType === 'CAPITAL') {
      return this.resolveCapitalAccount(userId);
    }
    return this.resolveCategoryAccount(userId, account, dto.categoryId, delta);
  }

  private async resolveCapitalAccount(userId: string): Promise<AccountWithId> {
    let capitalAccount = await this.accountRepository.findBySystemRoleForUpdate(userId, 'CAPITAL');

    if (!capitalAccount) {
      capitalAccount = await this.accountRepository.findByNameAndTypeForUpdate(
        userId,
        'Capital',
        'EQUITY',
      );
    }

    if (!capitalAccount || !capitalAccount.id) {
      throw new DomainValidationException('No se encontró la cuenta de sistema Capital.');
    }

    return capitalAccount as AccountWithId;
  }

  private async resolveCategoryAccount(
    userId: string,
    account: AccountWithId,
    categoryId: string | undefined,
    delta: number,
  ): Promise<AccountWithId> {
    if (!categoryId) {
      throw new DomainValidationException('Se requiere categoryId para ajustes por categoría.');
    }

    const categoryAccount = await this.accountRepository.findByIdForUpdate(categoryId, userId);

    if (!categoryAccount || !categoryAccount.id) {
      throw new EntityNotFoundException(`Categoría con ID ${categoryId} no encontrada`);
    }

    const isAsset = account.type === 'ASSET';
    const expectedCategoryType = resolveExpectedCategoryType(isAsset, delta);

    if (categoryAccount.type !== expectedCategoryType) {
      const actionWord = delta > 0 ? 'incrementar' : 'disminuir';
      const accountTypeName = isAsset ? 'activo' : 'pasivo';
      const expectedName = expectedCategoryType === 'INCOME' ? 'INGRESO' : 'EGRESO';
      throw new DomainValidationException(
        `Al ${actionWord} una cuenta de ${accountTypeName}, la contrapartida de resultados debe ser de tipo ${expectedName}.`,
      );
    }

    return categoryAccount as AccountWithId;
  }
}
