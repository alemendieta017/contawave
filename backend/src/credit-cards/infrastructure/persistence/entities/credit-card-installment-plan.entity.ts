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
import {
  CreditCardInstallmentPlanStatus,
  CreditCardPlanChargeRuleDto,
  PlanCalculatorMeta,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { CreditCardInstallmentEntity } from './credit-card-installment.entity';
import { CreditCardEntity } from './credit-card.entity';

@Entity('credit_card_installment_plans')
@Index(['purchaseTransactionId'], { unique: true })
@Check(`"total_capital" > 0`)
@Check(`"start_installment_number" >= 1`)
@Check(`"installments_count" >= 1`)
@Check(`"status" IN ('ACTIVE', 'FINISHED')`)
export class CreditCardInstallmentPlanEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'credit_card_id', type: 'uuid' })
  creditCardId: string;

  @ManyToOne(() => CreditCardEntity, (card) => card.installmentPlans, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'credit_card_id' })
  creditCard: CreditCardEntity;

  @Column({ name: 'purchase_transaction_id', type: 'uuid' })
  purchaseTransactionId: string;

  @ManyToOne(() => TransactionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'purchase_transaction_id' })
  purchaseTransaction: TransactionEntity;

  @Column({ type: 'varchar', length: 200 })
  description: string;

  @Column({ name: 'category_account_id', type: 'uuid' })
  categoryAccountId: string;

  @ManyToOne(() => AccountEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category_account_id' })
  categoryAccount: AccountEntity;

  @Column({ name: 'interest_expense_account_id', type: 'uuid', nullable: true })
  interestExpenseAccountId: string | null;

  @ManyToOne(() => AccountEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'interest_expense_account_id' })
  interestExpenseAccount: AccountEntity | null;

  @Column({ name: 'purchase_date', type: 'date' })
  purchaseDate: string;

  @Column({ name: 'total_capital', type: 'decimal', precision: 18, scale: 4 })
  totalCapital: number;

  @Column({ name: 'start_installment_number', type: 'int', default: 1 })
  startInstallmentNumber: number;

  @Column({ name: 'installments_count', type: 'int' })
  installmentsCount: number;

  @Column({ name: 'with_interest', type: 'boolean', default: false })
  withInterest: boolean;

  @Column({ name: 'annual_rate', type: 'decimal', precision: 8, scale: 4, default: 0 })
  annualRate: number;

  @Column({ name: 'is_estimated', type: 'boolean', default: false })
  isEstimated: boolean;

  @Column({ name: 'charge_rules_json', type: 'jsonb', default: () => "'[]'" })
  chargeRulesJson: CreditCardPlanChargeRuleDto[];

  @Column({ name: 'calculator_meta_json', type: 'jsonb', nullable: true })
  calculatorMetaJson: PlanCalculatorMeta | null;

  @Column({ name: 'is_preexisting', type: 'boolean', default: false })
  isPreexisting: boolean;

  @Column({ type: 'varchar', length: 15, default: 'ACTIVE' })
  status: CreditCardInstallmentPlanStatus;

  @Column({ name: 'terminated_at_date', type: 'date', nullable: true })
  terminatedAtDate: string | null;

  @Column({ name: 'terminated_statement_period', type: 'varchar', length: 7, nullable: true })
  terminatedStatementPeriod: string | null;

  @Column({
    name: 'accelerated_capital_amount',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  acceleratedCapitalAmount: number | null;

  @Column({
    name: 'refunded_billed_capital',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  refundedBilledCapital: number | null;

  @Column({ name: 'decay_fee_transaction_id', type: 'uuid', nullable: true })
  decayFeeTransactionId: string | null;

  @ManyToOne(() => TransactionEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'decay_fee_transaction_id' })
  decayFeeTransaction: TransactionEntity | null;

  @Column({ name: 'refund_transaction_id', type: 'uuid', nullable: true })
  refundTransactionId: string | null;

  @ManyToOne(() => TransactionEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'refund_transaction_id' })
  refundTransaction: TransactionEntity | null;

  @OneToMany(() => CreditCardInstallmentEntity, (inst) => inst.plan)
  installments: CreditCardInstallmentEntity[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt: Date;
}
