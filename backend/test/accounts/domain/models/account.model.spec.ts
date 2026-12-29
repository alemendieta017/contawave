import { Account } from '@/accounts/domain/models/account.model';

describe('Account domain model', () => {
  it('constructs with sensible defaults for standard accounts', () => {
    const account = new Account('acc-1', 'user-1', 'Banco Itaú', 'ASSET', 'cur-pyg');

    expect(account.id).toBe('acc-1');
    expect(account.userId).toBe('user-1');
    expect(account.name).toBe('Banco Itaú');
    expect(account.type).toBe('ASSET');
    expect(account.currencyId).toBe('cur-pyg');
    expect(account.parentId).toBeNull();
    expect(account.status).toBe('ACTIVE');
    expect(account.isCashOrBank).toBe(false);
    expect(account.metadata).toBeNull();
    expect(account.systemRole).toBeNull();
    expect(account.isControlAccount).toBe(false);
    expect(account.controlType).toBeNull();
  });

  it('constructs control and system accounts with explicit properties', () => {
    const controlAcc = new Account(
      undefined,
      'user-1',
      'Visa Itaú',
      'LIABILITY',
      'cur-pyg',
      'parent-1',
      'INACTIVE',
      false,
      { bank: 'Itaú' },
      'CAPITAL',
      true,
      'CREDIT_CARD',
    );

    expect(controlAcc.id).toBeUndefined();
    expect(controlAcc.parentId).toBe('parent-1');
    expect(controlAcc.status).toBe('INACTIVE');
    expect(controlAcc.metadata).toEqual({ bank: 'Itaú' });
    expect(controlAcc.systemRole).toBe('CAPITAL');
    expect(controlAcc.isControlAccount).toBe(true);
    expect(controlAcc.controlType).toBe('CREDIT_CARD');
  });
});
