import { AccountType, ControlAccountType, SystemRole } from '@sistema-contable/shared';

export type { AccountType, ControlAccountType, SystemRole };
export type AccountStatusValue = 'ACTIVE' | 'INACTIVE';

export class Account {
  constructor(
    public readonly id: string | undefined,
    public readonly userId: string,
    public name: string,
    public readonly type: AccountType,
    public readonly currencyId: string,
    public readonly parentId: string | null = null,
    public status: AccountStatusValue = 'ACTIVE',
    public isCashOrBank: boolean = false,
    public metadata: Record<string, unknown> | null = null,
    public systemRole: SystemRole | null = null,
    public isControlAccount: boolean = false,
    public controlType: ControlAccountType | null = null,
  ) {}
}
