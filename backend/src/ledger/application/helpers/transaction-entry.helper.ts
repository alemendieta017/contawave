import { CreateTransactionRequest } from '@sistema-contable/shared';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { Account, JournalEntry, Transaction } from '../../domain/models/ledger.model';
import { LedgerRepository } from '../../domain/repositories/ledger.repository';
import { CreditCardStatementTouch } from './credit-card-review-trigger.helper';
import { assertAccountOperableForManualEntry } from './transaction-guards.helper';

export interface BuiltTransactionEntries {
  journalEntries: JournalEntry[];
  accountsById: Map<string, Account>;
}

export async function buildValidatedJournalEntries(
  ledgerRepository: LedgerRepository,
  userId: string,
  entries: CreateTransactionRequest['entries'],
  rateMap: Map<string, number>,
): Promise<BuiltTransactionEntries> {
  const journalEntries: JournalEntry[] = [];
  const accountsById = new Map<string, Account>();

  for (const entry of entries) {
    const account = await ledgerRepository.findAccountForUpdate(entry.accountId, userId);

    if (!account) {
      throw new EntityNotFoundException(`Account with ID ${entry.accountId} not found`);
    }

    accountsById.set(account.id, account);
    assertAccountOperableForManualEntry(account);

    const rateAtDate = rateMap.get(account.currencyId) ?? 1.0;
    const amountBase = Number((entry.amount * rateAtDate).toFixed(4));

    journalEntries.push(
      new JournalEntry(
        undefined,
        entry.accountId,
        entry.entryType,
        entry.amount,
        amountBase,
        rateAtDate,
      ),
    );
  }

  return { journalEntries, accountsById };
}

export function collectCreditCardTouches(
  entries: JournalEntry[],
  accountsById: Map<string, Account>,
  accountingDate: string,
  overridePeriod?: string | null,
): CreditCardStatementTouch[] {
  const cardTouches: CreditCardStatementTouch[] = [];
  for (const e of entries) {
    const acc = accountsById.get(e.accountId);
    if (!acc) continue;
    if (overridePeriod !== undefined) {
      cardTouches.push({ account: acc, accountingDate, overridePeriod });
    } else {
      cardTouches.push({ account: acc, accountingDate });
    }
  }
  return cardTouches;
}

export function formatSavedTransactionResponse(savedTx: Transaction) {
  return {
    id: savedTx.id,
    accountingDate: savedTx.accountingDate,
    description: savedTx.description,
    entries: savedTx.entries.map((e) => ({
      id: e.id,
      accountId: e.accountId,
      entryType: e.entryType,
      amount: Number(e.amount),
      amountBase: Number(e.amountBase),
      rateAtDate: Number(e.rateAtDate),
    })),
  };
}
