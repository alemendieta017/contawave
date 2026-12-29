import {
  comparePeriods,
  CREDIT_CARD_BALANCE_TOLERANCE,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { isControlAccount } from '../../../ledger/application/helpers/transaction-guards.helper';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import { getOrCreateDefaultInterestExpenseAccount } from './credit-card-interest-account.helper';

export async function resolveInterestExpenseAccountId(params: {
  accountRepository: AccountRepository;
  userCurrencyService: UserCurrencyService;
  userId: string;
  requestedAccountId: string | null | undefined;
  requireAccount: boolean;
}): Promise<string | null> {
  const { accountRepository, userCurrencyService, userId, requestedAccountId, requireAccount } =
    params;

  if (requestedAccountId) {
    const intAcc = await accountRepository.findById(requestedAccountId, userId);
    if (
      !intAcc ||
      intAcc.status === 'INACTIVE' ||
      intAcc.type !== 'EXPENSE' ||
      intAcc.isCashOrBank ||
      isControlAccount(intAcc)
    ) {
      throw new DomainValidationException(
        'La cuenta de gasto de interés debe ser un gasto operable.',
      );
    }
    return intAcc.id!;
  }

  if (requireAccount) {
    const userBaseCurrency = await userCurrencyService.getUserBaseCurrency(userId);
    const defaultInt = await getOrCreateDefaultInterestExpenseAccount(
      accountRepository,
      userId,
      userBaseCurrency.id,
    );
    return defaultInt.id!;
  }

  return null;
}

export function validateAscendingUniqueInstallmentPeriods(
  rows: ReadonlyArray<{ targetStatementPeriod: string }>,
  options?: {
    uniqueMessage?: string;
    orderMessage?: string;
    onRow?: (row: { targetStatementPeriod: string }, index: number) => void;
  },
): void {
  const uniqueMessage =
    options?.uniqueMessage ?? 'Cada cuota debe tener un período de extracto único.';
  const orderMessage =
    options?.orderMessage ?? 'Los períodos de las cuotas deben estar en orden ascendente.';
  const seenPeriods = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    options?.onRow?.(row, i);
    if (seenPeriods.has(row.targetStatementPeriod)) {
      throw new DomainValidationException(uniqueMessage);
    }
    if (
      i > 0 &&
      comparePeriods(row.targetStatementPeriod, rows[i - 1].targetStatementPeriod) <= 0
    ) {
      throw new DomainValidationException(orderMessage);
    }
    seenPeriods.add(row.targetStatementPeriod);
  }
}

export function assertInstallmentCapitalMatchesTotal(
  rows: ReadonlyArray<{ principalAmount: number }>,
  expectedTotalCapital: number,
  decimals: number,
  errorMessage = 'La suma de capital de las cuotas debe coincidir con el capital total del plan.',
): number {
  const rowsCapitalSum = roundCreditCardMoney(
    rows.reduce((sum, r) => sum + roundCreditCardMoney(r.principalAmount, decimals), 0),
    decimals,
  );
  if (Math.abs(rowsCapitalSum - expectedTotalCapital) >= CREDIT_CARD_BALANCE_TOLERANCE) {
    throw new DomainValidationException(errorMessage);
  }
  return rowsCapitalSum;
}
