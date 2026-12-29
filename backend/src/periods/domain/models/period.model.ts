export type PeriodStatus = 'OPEN' | 'CLOSED' | 'PLANNING';

export type PeriodAccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

export class Period {
  constructor(
    public readonly id: string | undefined,
    public readonly userId: string,
    public readonly name: string,
    public readonly startDate: string,
    public readonly endDate: string,
    public status: PeriodStatus = 'OPEN',
  ) {}

  public static isDebitNature(accountType: PeriodAccountType): boolean {
    return accountType === 'ASSET' || accountType === 'EXPENSE';
  }

  public static isTemporaryAccount(accountType: PeriodAccountType): boolean {
    return accountType === 'INCOME' || accountType === 'EXPENSE';
  }
}

export class AccountPeriodBalance {
  constructor(
    public readonly id: string | undefined,
    public readonly accountId: string,
    public readonly periodId: string,
    public openingBalance: number,
    public totalDebits: number,
    public totalCredits: number,
    public closingBalance: number,
    public readonly lastUpdated?: Date,
  ) {}

  public static calculateClosing(
    opening: number,
    debits: number,
    credits: number,
    accountType: PeriodAccountType,
  ): number {
    const isDebitNature = Period.isDebitNature(accountType);
    if (isDebitNature) {
      return Number((Number(opening) + Number(debits) - Number(credits)).toFixed(4));
    } else {
      return Number((Number(opening) + Number(credits) - Number(debits)).toFixed(4));
    }
  }
}
