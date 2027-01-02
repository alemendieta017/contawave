import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { LoanChargeColumnKind } from '@sistema-contable/shared';
import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { LoanEntity } from './loan.entity';

@Entity('loan_charge_columns')
@Index(['loanId'])
@Check(`"charge_kind" IN ('calc', 'fixed', 'pct', 'variable')`)
export class LoanChargeColumnEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'loan_id', type: 'uuid' })
  loanId: string;

  @ManyToOne(() => LoanEntity, (loan) => loan.chargeColumns, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'loan_id' })
  loan: LoanEntity;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ name: 'expense_account_id', type: 'uuid' })
  expenseAccountId: string;

  @ManyToOne(() => AccountEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'expense_account_id' })
  expenseAccount: AccountEntity;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @Column({ name: 'charge_kind', type: 'varchar', length: 16, default: 'fixed' })
  chargeKind: LoanChargeColumnKind;

  @Column({ name: 'rule_value', type: 'decimal', precision: 18, scale: 4, default: 0 })
  ruleValue: number;

  @Column({ name: 'included_in_payment', type: 'boolean', default: false })
  includedInPayment: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;
}
