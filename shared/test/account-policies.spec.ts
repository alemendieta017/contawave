import { AccountType, getAccountCapabilities } from '@sistema-contable/shared';

describe('getAccountCapabilities', () => {
  it('allows full manual capabilities for a standard active expense or income account', () => {
    expect(
      getAccountCapabilities({
        type: AccountType.EXPENSE,
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
        controlType: null,
        systemRole: null,
        isSystem: false,
      }),
    ).toEqual({
      allowManualEntry: true,
      allowManualBudget: true,
      allowManualBalanceAdjustment: true,
      allowDirectManagement: true,
    });
  });

  it('disallows manual budget for cash/bank and equity accounts', () => {
    expect(
      getAccountCapabilities({
        type: AccountType.ASSET,
        status: 'ACTIVE',
        isCashOrBank: true,
      }),
    ).toEqual({
      allowManualEntry: true,
      allowManualBudget: false,
      allowManualBalanceAdjustment: true,
      allowDirectManagement: true,
    });

    expect(
      getAccountCapabilities({
        type: AccountType.EQUITY,
        status: 'ACTIVE',
        isCashOrBank: false,
      }),
    ).toEqual({
      allowManualEntry: true,
      allowManualBudget: false,
      allowManualBalanceAdjustment: true,
      allowDirectManagement: true,
    });
  });

  it('handles INACTIVE accounts preserving direct management only for non-control non-system accounts', () => {
    expect(
      getAccountCapabilities({
        type: AccountType.EXPENSE,
        status: 'INACTIVE',
      }),
    ).toEqual({
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: true,
    });

    expect(
      getAccountCapabilities({
        type: AccountType.LIABILITY,
        status: 'INACTIVE',
        isControlAccount: true,
        controlType: 'LOAN',
      }),
    ).toEqual({
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    });

    expect(
      getAccountCapabilities({
        type: AccountType.EQUITY,
        status: 'INACTIVE',
        systemRole: 'CAPITAL',
      }),
    ).toEqual({
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    });

    expect(
      getAccountCapabilities({
        type: AccountType.ASSET,
        status: 'INACTIVE',
        isSystem: true,
      }),
    ).toEqual({
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    });
  });

  it('allows manual entry only for active CREDIT_CARD control accounts', () => {
    expect(
      getAccountCapabilities({
        type: AccountType.LIABILITY,
        status: 'ACTIVE',
        controlType: 'CREDIT_CARD',
      }),
    ).toEqual({
      allowManualEntry: true,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    });
  });

  it('locks all operations for non-credit-card control accounts and control system roles', () => {
    const locked = {
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    };

    expect(getAccountCapabilities({ isControlAccount: true })).toEqual(locked);
    expect(getAccountCapabilities({ controlType: 'LOAN' })).toEqual(locked);
    expect(getAccountCapabilities({ controlType: 'RECEIVABLE' })).toEqual(locked);
    expect(getAccountCapabilities({ controlType: 'PAYABLE' })).toEqual(locked);
    expect(getAccountCapabilities({ systemRole: 'ACCOUNTS_RECEIVABLE' })).toEqual(locked);
    expect(getAccountCapabilities({ systemRole: 'ACCOUNTS_PAYABLE' })).toEqual(locked);
  });

  it('locks all operations for NET_INCOME system account', () => {
    expect(
      getAccountCapabilities({
        type: AccountType.EQUITY,
        status: 'ACTIVE',
        systemRole: 'NET_INCOME',
      }),
    ).toEqual({
      allowManualEntry: false,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    });
  });

  it('allows manual entry only for CAPITAL, RETAINED_EARNINGS, and generic system accounts', () => {
    const expected = {
      allowManualEntry: true,
      allowManualBudget: false,
      allowManualBalanceAdjustment: false,
      allowDirectManagement: false,
    };

    expect(getAccountCapabilities({ systemRole: 'CAPITAL' })).toEqual(expected);
    expect(getAccountCapabilities({ systemRole: 'RETAINED_EARNINGS' })).toEqual(expected);
    expect(getAccountCapabilities({ isSystem: true })).toEqual(expected);
  });
});
