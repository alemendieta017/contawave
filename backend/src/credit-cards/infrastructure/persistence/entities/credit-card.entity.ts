import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CreditCardStatus } from '@sistema-contable/shared';
import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { UserEntity } from '../../../../auth/infrastructure/persistence/entities/user.entity';
import { CurrencyEntity } from '../../../../currencies/infrastructure/persistence/entities/currency.entity';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { CreditCardInstallmentPlanEntity } from './credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from './credit-card-statement.entity';

@Entity('credit_cards')
@Index(['userId', 'status'])
@Index(['liabilityAccountId'], { unique: true })
@Check(`"default_closing_day" >= 1 AND "default_closing_day" <= 31`)
@Check(`"default_due_day" >= 1 AND "default_due_day" <= 31`)
@Check(`"credit_limit" IS NULL OR "credit_limit" > 0`)
@Check(`"status" IN ('ACTIVE', 'INACTIVE')`)
export class CreditCardEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ name: 'currency_id', type: 'uuid' })
  currencyId: string;

  @ManyToOne(() => CurrencyEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'currency_id' })
  currency: CurrencyEntity;

  @Column({ name: 'liability_account_id', type: 'uuid' })
  liabilityAccountId: string;

  @ManyToOne(() => AccountEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'liability_account_id' })
  liabilityAccount: AccountEntity;

  @Column({ name: 'default_closing_day', type: 'int' })
  defaultClosingDay: number;

  @Column({ name: 'default_due_day', type: 'int' })
  defaultDueDay: number;

  @Column({ name: 'credit_limit', type: 'decimal', precision: 18, scale: 4, nullable: true })
  creditLimit: number | null;

  @Column({ name: 'opening_date', type: 'date' })
  openingDate: string;

  @Column({ name: 'opening_transaction_id', type: 'uuid', nullable: true })
  openingTransactionId: string | null;

  @ManyToOne(() => TransactionEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'opening_transaction_id' })
  openingTransaction: TransactionEntity | null;

  @Column({ type: 'varchar', length: 15, default: 'ACTIVE' })
  status: CreditCardStatus;

  @OneToMany(() => CreditCardStatementEntity, (st) => st.creditCard)
  statements: CreditCardStatementEntity[];

  @OneToMany(() => CreditCardInstallmentPlanEntity, (plan) => plan.creditCard)
  installmentPlans: CreditCardInstallmentPlanEntity[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt: Date;
}
