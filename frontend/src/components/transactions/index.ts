import type { AccountOption } from '../../types/account';
import type { CurrencyInfo } from '../../lib/utils';
import type {
  AccountType,
  QuickOperationType,
  CreateTransactionRequest,
} from '@sistema-contable/shared';

// Export ModeSelector component
export { ModeSelector } from './ModeSelector';

// Export QuickTransactionForm component and props
export { QuickTransactionForm } from './QuickTransactionForm';

/**
 * Form values for Quick Transaction mode (5-step sequence)
 */
export interface QuickTransactionFormValues {
  accountingDate: string;
  operationType: QuickOperationType;
  primaryAccountId: string;
  secondaryAccountId: string;
  amount: number | '';
  description: string;
}

/**
 * State representation for an individual line in Free Journal mode
 */
export interface FreeJournalLineState {
  id: string;
  accountId: string;
  debitAmount: number | '';
  creditAmount: number | '';
}

/**
 * Form values for Free Journal Entry Grid
 */
export interface FreeJournalFormValues {
  accountingDate: string;
  description: string;
  lines: FreeJournalLineState[];
}

/**
 * Props for FreeJournalEntryGrid component
 */
export interface FreeJournalEntryGridProps {
  accounts: AccountOption[];
  baseCurrency?: CurrencyInfo;
  initialValues?: Partial<FreeJournalFormValues>;
  onSubmit: (payload: CreateTransactionRequest) => Promise<void>;
  onCancel: () => void;
  loading?: boolean;
  onQuickCreateAccount?: (
    initialName: string,
    lineIndex: number,
    suggestedType?: AccountType,
  ) => void;
  className?: string;
}

export { FreeJournalEntryGrid } from './FreeJournalEntryGrid';
