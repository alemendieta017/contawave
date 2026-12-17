import type { AccountType, ControlAccountType, SystemRole } from './index';

export interface AccountCapabilities {
  allowManualEntry: boolean;
  allowManualBudget: boolean;
  allowManualBalanceAdjustment: boolean;
  allowDirectManagement: boolean;
}

export interface AccountCapabilityInput {
  type?: AccountType | string;
  status?: 'ACTIVE' | 'INACTIVE' | string;
  isCashOrBank?: boolean;
  isControlAccount?: boolean;
  controlType?: ControlAccountType | string | null;
  systemRole?: SystemRole | string | null;
  isSystem?: boolean;
}

export function getAccountCapabilities(account: AccountCapabilityInput): AccountCapabilities {
  const isControl =
    Boolean(account.isControlAccount) ||
    account.controlType === 'LOAN' ||
    account.controlType === 'RECEIVABLE' ||
    account.controlType === 'PAYABLE' ||
    account.controlType === 'CREDIT_CARD' ||
    account.systemRole === 'ACCOUNTS_RECEIVABLE' ||
    account.systemRole === 'ACCOUNTS_PAYABLE';

  const isSystemReserved = Boolean(account.systemRole) || Boolean(account.isSystem);

  if (account.status === 'INACTIVE') {
    return {
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: !isControl && !isSystemReserved,
    };
  }

  if (account.controlType === 'CREDIT_CARD') {
    return {
      allowManualEntry: true,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    };
  }

  if (isControl) {
    return {
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    };
  }

  if (account.systemRole === 'NET_INCOME') {
    return {
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    };
  }

  if (
    account.systemRole === 'CAPITAL' ||
    account.systemRole === 'RETAINED_EARNINGS' ||
    account.isSystem
  ) {
    return {
      allowManualEntry: true,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    };
  }

  return {
    allowManualEntry: true,
    allowManualBudget: !account.isCashOrBank && account.type !== 'EQUITY',
    allowManualBalanceAdjustment: true,
    allowDirectManagement: true,
  };
}
