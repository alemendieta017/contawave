import { PersistedStatementSnapshot } from '@sistema-contable/shared';

export interface CreditCardReviewRecord {
  id: string;
  liabilityAccountId: string;
  openingDate: string;
  defaultClosingDay: number;
  defaultDueDay: number;
  statements: PersistedStatementSnapshot[];
}

export abstract class CreditCardReviewPort {
  abstract getCycleOverridePeriod(transactionId: string): Promise<string | null>;
  abstract findCardsWithStatementsByLiabilityAccounts(
    userId: string,
    liabilityAccountIds: string[],
  ): Promise<CreditCardReviewRecord[]>;
  abstract flagStatementsForReview(statementIds: string[]): Promise<void>;
}
