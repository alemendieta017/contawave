import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  RawCardLedgerMovement,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { CardLedgerTransactionInput } from './credit-card.model';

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

export function extractLedgerMovementsForCard(params: {
  liabilityAccountId: string;
  openingTransactionId: string | null;
  excludedTransactionIds: Set<string>;
  transactions: CardLedgerTransactionInput[];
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
