import { PeriodAccountType } from '../../domain/models/period.model';

export interface PeriodAccountSummary {
  id: string;
  userId: string;
  type: PeriodAccountType;
}

export interface DefaultBudgetEntry {
  periodId: string;
  name: string;
}

export abstract class PeriodBalanceQueryPort {
  abstract findUserAccounts(userId: string, accountIds?: string[]): Promise<PeriodAccountSummary[]>;
  abstract ensureDefaultBudget(userId: string, periodId: string, name: string): Promise<void>;
  abstract ensureDefaultBudgets(userId: string, entries: DefaultBudgetEntry[]): Promise<void>;
}
