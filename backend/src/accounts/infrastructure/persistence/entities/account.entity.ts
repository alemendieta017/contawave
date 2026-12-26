import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { ControlAccountType, SystemRole } from '@sistema-contable/shared';
import { CurrencyEntity } from '../../../../currencies/infrastructure/persistence/entities/currency.entity';

@Entity('accounts')
@Index(['userId', 'name'], { unique: true })
@Index(['userId', 'systemRole'], { unique: true, where: 'system_role IS NOT NULL' })
export class AccountEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne('UserEntity')
  @JoinColumn({ name: 'user_id' })
  user?: unknown;

  @Column()
  name: string;

  @Column({ name: 'parent_id', nullable: true })
  parentId: string | null;

  @ManyToOne(() => AccountEntity)
  @JoinColumn({ name: 'parent_id' })
  parent?: AccountEntity;

  @Column({ type: 'varchar', length: 15 })
  type: 'ASSET' | 'LIABILITY' | 'EQUITY' | 'INCOME' | 'EXPENSE';

  @Column({ name: 'currency_id' })
  currencyId: string;

  @ManyToOne(() => CurrencyEntity)
  @JoinColumn({ name: 'currency_id' })
  currency?: CurrencyEntity;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status: 'ACTIVE' | 'INACTIVE';

  @Column({ name: 'is_cash_or_bank', type: 'boolean', default: false })
  isCashOrBank: boolean;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ name: 'system_role', type: 'varchar', length: 30, nullable: true })
  systemRole: SystemRole | null;

  @Column({ name: 'is_control_account', type: 'boolean', default: false })
  isControlAccount: boolean;

  @Column({ name: 'control_type', type: 'varchar', length: 20, nullable: true })
  controlType: ControlAccountType | null;
}
