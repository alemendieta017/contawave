import { Injectable } from '@nestjs/common';
import { getAccountCapabilities } from '@sistema-contable/shared';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  AccountsSummaryQueryPort,
  AccountsSummaryResponse,
} from '../ports/accounts-summary-query.port';

@Injectable()
export class GetAccountsSummaryUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly accountsSummaryQuery: AccountsSummaryQueryPort,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(userId: string): Promise<AccountsSummaryResponse> {
    return this.txManager.runInTransaction(
      async () => {
        const inputs = await this.accountsSummaryQuery.getSummaryCalculationInputs(userId);
        const rateMap = await this.userCurrencyService.getRateMapForUser(userId);

        let totalAssets = 0;
        let totalLiabilities = 0;

        const accountSummaries = inputs.accounts.map((acc) => {
          const baseBalance = inputs.baseBalances.get(acc.id) ?? 0;
          const sums = inputs.incrementalSums[acc.id] || { DEBIT: 0, CREDIT: 0 };
          const delta =
            acc.type === 'ASSET' || acc.type === 'EXPENSE'
              ? sums.DEBIT - sums.CREDIT
              : sums.CREDIT - sums.DEBIT;

          const balance = Number((baseBalance + delta).toFixed(4));

          if (acc.type === 'ASSET') {
            totalAssets += balance;
          } else if (acc.type === 'LIABILITY') {
            totalLiabilities += balance;
          }

          return {
            ...acc,
            rateToBase: rateMap.get(acc.currencyId) ?? 1,
            linkedLoanId: inputs.loanIdByLiabilityAccountId.get(acc.id) || null,
            linkedCreditCardId: inputs.creditCardIdByLiabilityAccountId.get(acc.id) || null,
            capabilities: getAccountCapabilities(acc),
            balance,
          };
        });

        totalAssets = Number(totalAssets.toFixed(4));
        totalLiabilities = Number(totalLiabilities.toFixed(4));
        const netWorth = Number((totalAssets - totalLiabilities).toFixed(4));

        return {
          netWorth,
          totalAssets,
          totalLiabilities,
          accounts: accountSummaries,
        };
      },
      { isolation: 'READ UNCOMMITTED' },
    );
  }
}
