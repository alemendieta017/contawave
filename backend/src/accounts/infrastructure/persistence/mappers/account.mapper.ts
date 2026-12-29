import { Account } from '../../../domain/models/account.model';
import { AccountEntity } from '../entities/account.entity';

export class AccountMapper {
  static toDomain(entity: AccountEntity): Account {
    return new Account(
      entity.id,
      entity.userId,
      entity.name,
      entity.type,
      entity.currencyId,
      entity.parentId ?? null,
      entity.status,
      Boolean(entity.isCashOrBank),
      entity.metadata ?? null,
      entity.systemRole ?? null,
      Boolean(entity.isControlAccount),
      entity.controlType ?? null,
    );
  }

  static toPersistence(account: Account): Partial<AccountEntity> {
    return {
      ...(account.id ? { id: account.id } : {}),
      userId: account.userId,
      name: account.name,
      type: account.type,
      currencyId: account.currencyId,
      parentId: account.parentId ?? null,
      status: account.status,
      isCashOrBank: account.isCashOrBank,
      metadata: account.metadata ?? null,
      systemRole: account.systemRole ?? null,
      isControlAccount: account.isControlAccount,
      controlType: account.controlType ?? null,
    };
  }
}
