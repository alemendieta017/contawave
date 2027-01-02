import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import {
  CreditCardInstallmentInterestPostingState,
  CreditCardInstallmentStatus,
} from '@sistema-contable/shared';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { CreditCardInstallmentPlanEntity } from './credit-card-installment-plan.entity';

@Entity('credit_card_installments')
@Index(['planId', 'installmentNumber'], { unique: true })
@Index(['targetStatementPeriod'])
@Index('IDX_cc_installments_pending_interest', ['planId', 'targetStatementPeriod'], {
  where: `"interest_posting_state" = 'PENDING' AND "status" = 'SCHEDULED'`,
})
@Check(`"installment_number" >= 1`)
@Check(`"principal_amount" > 0`)
@Check(`"interest_amount" >= 0`)
@Check(`"status" IN ('SCHEDULED', 'CANCELLED')`)
@Check(`"interest_posting_state" IN ('PENDING', 'POSTED', 'SKIPPED')`)
export class CreditCardInstallmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'plan_id', type: 'uuid' })
  planId: string;

  @ManyToOne(() => CreditCardInstallmentPlanEntity, (plan) => plan.installments, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'plan_id' })
  plan: CreditCardInstallmentPlanEntity;

  @Column({ name: 'installment_number', type: 'int' })
  installmentNumber: number;

  @Column({ name: 'target_statement_period', type: 'varchar', length: 7 })
  targetStatementPeriod: string;

  @Column({ name: 'principal_amount', type: 'decimal', precision: 18, scale: 4 })
  principalAmount: number;

  @Column({ name: 'interest_amount', type: 'decimal', precision: 18, scale: 4, default: 0 })
  interestAmount: number;

  @Column({ name: 'interest_transaction_id', type: 'uuid', nullable: true })
  interestTransactionId: string | null;

  @ManyToOne(() => TransactionEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'interest_transaction_id' })
  interestTransaction: TransactionEntity | null;

  @Column({ name: 'interest_posting_state', type: 'varchar', length: 10, default: 'PENDING' })
  interestPostingState: CreditCardInstallmentInterestPostingState;

  @Column({ name: 'charges_json', type: 'jsonb', default: () => "'{}'" })
  chargesJson: Record<string, number>;

  @Column({ name: 'manual_overrides_json', type: 'jsonb', default: () => "'[]'" })
  manualOverridesJson: string[];

  @Column({ name: 'charges_transaction_ids_json', type: 'jsonb', default: () => "'{}'" })
  chargesTransactionIdsJson: Record<string, string>;

  @Column({ type: 'varchar', length: 15, default: 'SCHEDULED' })
  status: CreditCardInstallmentStatus;
}
