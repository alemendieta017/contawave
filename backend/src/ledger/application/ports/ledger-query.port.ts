import { TransactionOriginModule } from '@sistema-contable/shared';

export interface LedgerTransactionAccountCurrencyView {
  id: string;
  code: string;
  name: string;
  symbol: string;
  rateToBase: number;
  defaultRateToUsd?: number;
  isBase: boolean;
  decimalPlaces: number;
}

export interface LedgerTransactionAccountView {
  id: string;
  userId: string;
  name: string;
  parentId: string | null;
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';
  currencyId: string;
  currency?: LedgerTransactionAccountCurrencyView;
  status: 'ACTIVE' | 'INACTIVE';
  isCashOrBank: boolean;
  metadata: Record<string, unknown> | null;
  systemRole: string | null;
  isControlAccount: boolean;
  controlType: string | null;
}

export interface LedgerJournalEntryView {
  id: string;
  transactionId: string;
  accountId: string;
  account?: LedgerTransactionAccountView;
  entryType: 'DEBIT' | 'CREDIT';
  amount: number;
  amountBase: number;
  rateAtDate: number;
}

export interface LedgerTransactionView {
  id: string;
  userId: string;
  accountingDate: string;
  description: string;
  originModule: TransactionOriginModule;
  originEntityId: string | null;
  entries: LedgerJournalEntryView[];
  createdAt: Date;
}

export abstract class LedgerQueryPort {
  abstract listTransactions(
    userId: string,
    startDate?: string,
    endDate?: string,
  ): Promise<LedgerTransactionView[]>;
  abstract getTransactionById(
    userId: string,
    transactionId: string,
  ): Promise<LedgerTransactionView | null>;
}
