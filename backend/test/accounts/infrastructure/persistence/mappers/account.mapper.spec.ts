import { Account } from '@/accounts/domain/models/account.model';
import { AccountEntity } from '@/accounts/infrastructure/persistence/entities/account.entity';
import { AccountMapper } from '@/accounts/infrastructure/persistence/mappers/account.mapper';

describe('AccountMapper', () => {
  it('toDomain maps AccountEntity fields, coerces booleans, and normalizes nullables', () => {
    const entity = {
      id: 'acc-1',
      userId: 'user-1',
      name: 'Banco Atlas',
      type: 'ASSET',
      currencyId: 'cur-pyg',
      parentId: undefined as unknown as string | null,
      status: 'ACTIVE',
      isCashOrBank: 1 as unknown as boolean,
      metadata: { accountNumber: '1234' },
      systemRole: undefined as unknown as null,
      isControlAccount: 0 as unknown as boolean,
      controlType: undefined as unknown as null,
    } as AccountEntity;

    const domain = AccountMapper.toDomain(entity);

    expect(domain).toBeInstanceOf(Account);
    expect(domain).toEqual({
      id: 'acc-1',
      userId: 'user-1',
      name: 'Banco Atlas',
      type: 'ASSET',
      currencyId: 'cur-pyg',
      parentId: null,
      status: 'ACTIVE',
      isCashOrBank: true,
      metadata: { accountNumber: '1234' },
      systemRole: null,
      isControlAccount: false,
      controlType: null,
    });
  });

  it('toPersistence includes id when present and omits id when undefined', () => {
    const existing = new Account(
      'acc-1',
      'user-1',
      'Visa',
      'LIABILITY',
      'cur-pyg',
      'parent-1',
      'INACTIVE',
      false,
      { last4: '4242' },
      'CAPITAL',
      true,
      'CREDIT_CARD',
    );
    expect(AccountMapper.toPersistence(existing)).toEqual({
      id: 'acc-1',
      userId: 'user-1',
      name: 'Visa',
      type: 'LIABILITY',
      currencyId: 'cur-pyg',
      parentId: 'parent-1',
      status: 'INACTIVE',
      isCashOrBank: false,
      metadata: { last4: '4242' },
      systemRole: 'CAPITAL',
      isControlAccount: true,
      controlType: 'CREDIT_CARD',
    });

    const fresh = new Account(undefined, 'user-1', 'Caja', 'ASSET', 'cur-pyg');
    const persistenceFresh = AccountMapper.toPersistence(fresh);
    expect(persistenceFresh).not.toHaveProperty('id');
    expect(persistenceFresh.parentId).toBeNull();
    expect(persistenceFresh.systemRole).toBeNull();
    expect(persistenceFresh.controlType).toBeNull();
  });
});
