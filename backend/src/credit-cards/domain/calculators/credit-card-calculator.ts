import {
  CREDIT_CARD_BALANCE_TOLERANCE,
  RawCardLedgerMovement,
  resolveTodayIso,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { CardLedgerTransactionInput } from '../models/credit-card.model';

export { resolveTodayIso };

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

function resolveMovementKind(
  tx: CardLedgerTransactionInput,
  openingTransactionId: string | null,
  netCredit: number,
  touchesCash: boolean,
  isCapitalCounterpart: boolean,
  postedInterestTxIds?: Set<string>,
): RawCardLedgerMovement['kind'] {
  if (openingTransactionId && tx.id === openingTransactionId) {
    return 'OPENING_BALANCE';
  }
  if (postedInterestTxIds?.has(tx.id)) {
    return 'INSTALLMENT_INTEREST';
  }
  if (tx.originModule === 'BALANCE_ADJUSTMENT' || isCapitalCounterpart) {
    return 'BALANCE_ADJUSTMENT';
  }
  if (netCredit < 0) {
    return touchesCash ? 'PAYMENT' : 'REFUND';
  }
  return 'PURCHASE';
}

function mapTransactionToCardMovement(
  tx: CardLedgerTransactionInput,
  liabilityAccountId: string,
  openingTransactionId: string | null,
  decimalPlaces: number,
  postedInterestTxIds?: Set<string>,
): RawCardLedgerMovement | null {
  const entries = Array.isArray(tx.entries) ? tx.entries : [];
  const cardEntries = entries.filter((e) => e.accountId === liabilityAccountId);
  if (cardEntries.length === 0) {
    return null;
  }

  let netCredit = 0;
  for (const ce of cardEntries) {
    const amt = Number(ce.amount || 0);
    netCredit += ce.entryType === 'CREDIT' ? amt : -amt;
  }
  netCredit = roundCreditCardMoney(netCredit, decimalPlaces);

  if (Math.abs(netCredit) < CREDIT_CARD_BALANCE_TOLERANCE) {
    return null;
  }

  const counterparts = entries.filter((e) => e.accountId !== liabilityAccountId);
  const touchesCash = counterparts.some((e) => Boolean(e.account?.isCashOrBank));
  const primaryCounterpart = counterparts[0] || null;
  const kind = resolveMovementKind(
    tx,
    openingTransactionId,
    netCredit,
    touchesCash,
    primaryCounterpart?.account?.systemRole === 'CAPITAL',
    postedInterestTxIds,
  );

  return {
    id: `tx-${tx.id}`,
    transactionId: tx.id,
    kind,
    date: String(tx.accountingDate),
    description: tx.description,
    counterpartAccountId: primaryCounterpart?.accountId || null,
    counterpartAccountName: primaryCounterpart?.account?.name || null,
    amount: netCredit,
    touchesCash: kind === 'PAYMENT',
  };
}

export function extractLedgerMovementsForCard(params: {
  liabilityAccountId: string;
  openingTransactionId: string | null;
  excludedTransactionIds: Set<string>;
  postedInterestTxIds?: Set<string>;
  transactions: CardLedgerTransactionInput[];
  decimalPlaces: number;
}): RawCardLedgerMovement[] {
  const {
    liabilityAccountId,
    openingTransactionId,
    excludedTransactionIds,
    postedInterestTxIds,
    transactions,
    decimalPlaces,
  } = params;

  const movements: RawCardLedgerMovement[] = [];

  for (const tx of transactions) {
    if (excludedTransactionIds.has(tx.id)) {
      continue;
    }

    const movement = mapTransactionToCardMovement(
      tx,
      liabilityAccountId,
      openingTransactionId,
      decimalPlaces,
      postedInterestTxIds,
    );
    if (movement) {
      movements.push(movement);
    }
  }

  return movements;
}
