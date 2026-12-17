import type { AccountCapabilities, AccountType } from '@sistema-contable/shared';

export interface AccountOption {
  id: string;
  name: string;
  type: AccountType;
  currencyId?: string;
  currencyCode?: string;
  currencySymbol?: string;
  decimalPlaces?: number;
  rateToBase?: number;
  parentId?: string | null;
  systemRole?: string | null;
  isControlAccount?: boolean;
  controlType?: string | null;
  linkedLoanId?: string | null;
  linkedCreditCardId?: string | null;
  capabilities?: AccountCapabilities;
  status?: 'ACTIVE' | 'INACTIVE';
  balance?: number;
  isCashOrBank?: boolean;
}
