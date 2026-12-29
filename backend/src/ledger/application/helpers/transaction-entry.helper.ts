import { CreateTransactionRequest } from '@sistema-contable/shared';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { JournalEntry, Transaction } from '../../domain/models/ledger.model';
import { LedgerRepository } from '../../domain/repositories/ledger.repository';
import { assertAccountOperableForManualEntry } from './transaction-guards.helper';

export async function buildValidatedJournalEntries(
  ledgerRepository: LedgerRepository,
  userId: string,
  entries: CreateTransactionRequest['entries'],
  rateMap: Map<string, number>,
): Promise<JournalEntry[]> {
  const journalEntries: JournalEntry[] = [];

  for (const entry of entries) {
    const account = await ledgerRepository.findAccountForUpdate(entry.accountId, userId);

    if (!account) {
      throw new EntityNotFoundException(`Account with ID ${entry.accountId} not found`);
    }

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

  return journalEntries;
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
