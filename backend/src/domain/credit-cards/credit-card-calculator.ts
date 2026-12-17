import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  RawCardLedgerMovement,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';

export function resolveTodayIso(timezoneOffsetMinutes?: number): string {
  const now = new Date();
  const effective =
    typeof timezoneOffsetMinutes === 'number' && Number.isFinite(timezoneOffsetMinutes)
      ? new Date(now.getTime() - timezoneOffsetMinutes * 60_000)
      : now;
  return effective.toISOString().slice(0, 10);
}

export function distributeInstallmentPrincipals(
  totalCapital: number,
  count: number,
  decimals: number,
): number[] {
  const safeCount = Math.max(1, Math.floor(count));
  const factor = Math.pow(10, Math.max(0, Math.min(4, decimals)));
  const totalUnits = Math.round(Number(totalCapital) * factor);
  const baseUnits = Math.floor(totalUnits / safeCount);
  const remainderUnits = totalUnits - baseUnits * safeCount;

  const result: number[] = [];
  for (let i = 0; i < safeCount; i++) {
    const units = i === safeCount - 1 ? baseUnits + remainderUnits : baseUnits;
    result.push(roundCreditCardMoney(units / factor, decimals));
  }
  return result;
}

export async function getOrCreateDefaultInterestExpenseAccount(
  em: EntityManager,
  userId: string,
  baseCurrencyId?: string,
): Promise<AccountEntity> {
  const userAccounts = (await em.find(AccountEntity, { where: { userId } })) || [];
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

  let resolvedCurrencyId = baseCurrencyId;
  if (!resolvedCurrencyId) {
    const user =
      typeof em.findOne === 'function'
        ? await em.findOne(UserEntity, { where: { id: userId } })
        : null;
    if (user?.baseCurrencyId) {
      resolvedCurrencyId = user.baseCurrencyId;
    } else {
      const baseCurrency =
        (await em.findOne(CurrencyEntity, { where: { isBase: true } })) ||
        (await em.findOne(CurrencyEntity, { where: {} }));

      if (!baseCurrency) {
        throw new BadRequestException(
          'No existe una moneda base configurada para crear la categoría de intereses.',
        );
      }
      resolvedCurrencyId = baseCurrency.id;
    }
  }

  const created = em.create(AccountEntity, {
    userId,
    name: 'Intereses y Cargos Financieros',
    type: 'EXPENSE',
    currencyId: resolvedCurrencyId,
    status: 'ACTIVE',
    isCashOrBank: false,
    systemRole: null,
    isControlAccount: false,
    controlType: null,
    metadata: null,
    parentId: null,
  });
  return em.save(AccountEntity, created);
}

export function extractLedgerMovementsForCard(params: {
  liabilityAccountId: string;
  openingTransactionId: string | null;
  excludedTransactionIds: Set<string>;
  transactions: TransactionEntity[];
  decimalPlaces: number;
}): RawCardLedgerMovement[] {
  const {
    liabilityAccountId,
    openingTransactionId,
    excludedTransactionIds,
    transactions,
    decimalPlaces,
  } = params;

  const movements: RawCardLedgerMovement[] = [];

  for (const tx of transactions) {
    if (excludedTransactionIds.has(tx.id)) {
      continue;
    }

    const entries = Array.isArray(tx.entries) ? tx.entries : [];
    const cardEntries = entries.filter((e) => e.accountId === liabilityAccountId);
    if (cardEntries.length === 0) {
      continue;
    }

    let netCredit = 0;
    for (const ce of cardEntries) {
      const amt = Number(ce.amount || 0);
      netCredit += ce.entryType === 'CREDIT' ? amt : -amt;
    }
    netCredit = roundCreditCardMoney(netCredit, decimalPlaces);

    if (Math.abs(netCredit) < CREDIT_CARD_BALANCE_TOLERANCE) {
      continue;
    }

    const counterparts = entries.filter((e) => e.accountId !== liabilityAccountId);
    const touchesCash = counterparts.some((e) => Boolean(e.account?.isCashOrBank));
    const primaryCounterpart = counterparts[0] || null;

    let kind: RawCardLedgerMovement['kind'];
    if (openingTransactionId && tx.id === openingTransactionId) {
      kind = 'OPENING_BALANCE';
    } else if (netCredit < 0) {
      kind = touchesCash ? 'PAYMENT' : 'REFUND';
    } else {
      kind = 'PURCHASE';
    }

    movements.push({
      id: `tx-${tx.id}`,
      transactionId: tx.id,
      kind,
      date: String(tx.accountingDate),
      description: tx.description,
      counterpartAccountId: primaryCounterpart?.accountId || null,
      counterpartAccountName: primaryCounterpart?.account?.name || null,
      amount: netCredit,
      touchesCash: kind === 'PAYMENT',
    });
  }

  return movements;
}
