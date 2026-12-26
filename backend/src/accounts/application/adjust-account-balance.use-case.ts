import { Injectable } from '@nestjs/common';
import { AdjustAccountBalanceRequest, getAccountCapabilities } from '@sistema-contable/shared';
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
        const account = await this.accountRepository.findByIdForUpdate(accountId, userId);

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
            `La cuenta "${account.name}" pertenece a una tarjeta de crédito. Ajusta su saldo desde el cierre de extracto en Tarjetas de Crédito.`,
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

        let targetEntryType: 'DEBIT' | 'CREDIT';
        let counterpartEntryType: 'DEBIT' | 'CREDIT';
        let counterpartAccount: Account;

        if (dto.adjustmentType === 'CAPITAL') {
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

          if (!capitalAccount || !capitalAccount.id) {
            throw new DomainValidationException('No se encontró la cuenta de sistema Capital.');
          }

          counterpartAccount = capitalAccount;

          if (isDebitNature) {
            if (delta > 0) {
              targetEntryType = 'DEBIT';
              counterpartEntryType = 'CREDIT';
            } else {
              targetEntryType = 'CREDIT';
              counterpartEntryType = 'DEBIT';
            }
          } else {
            if (delta > 0) {
              targetEntryType = 'CREDIT';
              counterpartEntryType = 'DEBIT';
            } else {
              targetEntryType = 'DEBIT';
              counterpartEntryType = 'CREDIT';
            }
          }
        } else {
          if (!dto.categoryId) {
            throw new DomainValidationException(
              'Se requiere categoryId para ajustes por categoría.',
            );
          }

          const categoryAccount = await this.accountRepository.findByIdForUpdate(
            dto.categoryId,
            userId,
          );

          if (!categoryAccount || !categoryAccount.id) {
            throw new EntityNotFoundException(`Categoría con ID ${dto.categoryId} no encontrada`);
          }

          const isAsset = account.type === 'ASSET';
          const expectedCategoryType: 'INCOME' | 'EXPENSE' = isAsset
            ? delta > 0
              ? 'INCOME'
              : 'EXPENSE'
            : delta > 0
              ? 'EXPENSE'
              : 'INCOME';

          if (categoryAccount.type !== expectedCategoryType) {
            const actionWord = delta > 0 ? 'incrementar' : 'disminuir';
            const accountTypeName = isAsset ? 'activo' : 'pasivo';
            const expectedName = expectedCategoryType === 'INCOME' ? 'INGRESO' : 'EGRESO';
            throw new DomainValidationException(
              `Al ${actionWord} una cuenta de ${accountTypeName}, la contrapartida de resultados debe ser de tipo ${expectedName}.`,
            );
          }

          counterpartAccount = categoryAccount;

          if (isDebitNature) {
            if (delta > 0) {
              targetEntryType = 'DEBIT';
              counterpartEntryType = 'CREDIT';
            } else {
              targetEntryType = 'CREDIT';
              counterpartEntryType = 'DEBIT';
            }
          } else {
            if (delta > 0) {
              targetEntryType = 'CREDIT';
              counterpartEntryType = 'DEBIT';
            } else {
              targetEntryType = 'DEBIT';
              counterpartEntryType = 'CREDIT';
            }
          }
        }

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
              accountId: counterpartAccount.id!,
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
            accountId: counterpartAccount.id!,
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
}
