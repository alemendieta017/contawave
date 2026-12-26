import {
  CommitmentFlowDirection,
  CommitmentOriginType,
  SettlementType,
} from '@sistema-contable/shared';

export class Contact {
  constructor(
    public readonly id: string,
    public readonly userId: string,
    public name: string,
    public notes: string | null = null,
    public readonly createdAt: Date = new Date(),
  ) {}
}

export class CommitmentSettlement {
  constructor(
    public readonly id: string,
    public readonly installmentId: string,
    public readonly transactionId: string,
    public readonly journalEntryId: string,
    public readonly settlementType: SettlementType,
    public readonly amount: number,
    public readonly settledAt: string,
    public readonly createdAt: Date = new Date(),
    public readonly cashAccountId: string | null = null,
    public readonly cashAccountName: string | null = null,
  ) {}
}

export class CommitmentInstallment {
  constructor(
    public readonly id: string,
    public readonly commitmentId: string,
    public installmentNumber: number,
    public dueDate: string | null,
    public amount: number,
    public settlements: CommitmentSettlement[] = [],
  ) {}
}

export interface CommitmentTransactionEntrySummary {
  accountId: string;
  accountName: string;
  entryType: 'DEBIT' | 'CREDIT';
  amount: number;
}

export interface CommitmentInitialTransactionSummary {
  id: string;
  accountingDate: string;
  description: string;
  entries: CommitmentTransactionEntrySummary[];
}

export class Commitment {
  constructor(
    public readonly id: string,
    public readonly userId: string,
    public contactId: string,
    public readonly direction: CommitmentFlowDirection,
    public originType: CommitmentOriginType,
    public description: string,
    public notes: string | null,
    public totalAmount: number,
    public categoryAccountId: string | null,
    public cashAccountId: string | null,
    public readonly controlAccountId: string,
    public readonly initialTransactionId: string,
    public readonly createdAt: Date = new Date(),
    public installments: CommitmentInstallment[] = [],
    public contactName: string = 'Contacto',
    public categoryAccountName: string | null = null,
    public cashAccountName: string | null = null,
    public controlAccountName: string = 'Cuenta de Control',
    public initialTransaction: CommitmentInitialTransactionSummary | null = null,
  ) {}
}

export interface ScheduledCommitmentInstallment {
  id: string;
  commitmentId: string;
  installmentNumber: number;
  dueDate: string | null;
  amount: number;
  settlements: CommitmentSettlement[];
  commitmentDirection: CommitmentFlowDirection;
  commitmentDescription: string;
  commitmentCategoryAccountId: string | null;
  commitmentControlAccountId: string;
  commitmentContactId: string;
  commitmentContactName: string;
}
