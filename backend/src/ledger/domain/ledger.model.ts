import {
  AccountType,
  ControlAccountType,
  SystemRole,
  TransactionOriginModule,
} from '@sistema-contable/shared';

export type { AccountType, ControlAccountType, SystemRole, TransactionOriginModule };

export class Account {
  constructor(
    public readonly id: string,
    public readonly userId: string,
    public readonly name: string,
    public readonly type: AccountType,
    public readonly currencyId: string,
    public readonly parentId?: string | null,
    public status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE',
    public readonly metadata?: Record<string, unknown> | null,
    public systemRole?: SystemRole | null,
    public isCashOrBank: boolean = false,
    public isControlAccount: boolean = false,
    public controlType: ControlAccountType | null = null,
  ) {}
}

export class JournalEntry {
  constructor(
    public readonly id: string | undefined,
    public readonly accountId: string,
    public readonly entryType: 'DEBIT' | 'CREDIT',
    public readonly amount: number,
    public readonly amountBase: number,
    public readonly rateAtDate: number = 1.0,
  ) {}
}

export class Transaction {
  constructor(
    public readonly id: string | undefined,
    public readonly userId: string,
    public accountingDate: string,
    public description: string,
    public readonly entries: JournalEntry[],
    public readonly createdAt?: Date,
    public readonly originModule: TransactionOriginModule = 'MANUAL',
    public readonly originEntityId: string | null = null,
  ) {}

  /**
   * Enforces double-entry constraint: sum of DEBITS must equal sum of CREDITS.
   * Tolerates floating-point discrepancies up to a tiny margin (e.g. 0.0001).
   */
  public isBalanced(): boolean {
    let balance = 0;
    for (const entry of this.entries) {
      if (entry.entryType === 'DEBIT') {
        balance += entry.amountBase;
      } else {
        balance -= entry.amountBase;
      }
    }
    return Math.abs(balance) < 0.0001;
  }

  /**
   * Returns the discrepancy amount if unbalanced.
   */
  public getDiscrepancy(): number {
    let balance = 0;
    for (const entry of this.entries) {
      if (entry.entryType === 'DEBIT') {
        balance += entry.amountBase;
      } else {
        balance -= entry.amountBase;
      }
    }
    return Math.abs(balance);
  }
}
