import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CreditCardInstallmentStatus } from '@sistema-contable/shared';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { CreditCardInstallmentPlanEntity } from './credit-card-installment-plan.entity';

@Entity('credit_card_installments')
@Index(['planId', 'installmentNumber'], { unique: true })
@Index(['targetStatementPeriod'])
@Check(`"installment_number" >= 1`)
@Check(`"principal_amount" > 0`)
@Check(`"interest_amount" >= 0`)
@Check(`"status" IN ('SCHEDULED', 'ACCELERATED', 'CANCELLED')`)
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

  @Column({ name: 'absorbed_by_catchup', type: 'boolean', default: false })
  absorbedByCatchup: boolean;

  @Column({ type: 'varchar', length: 15, default: 'SCHEDULED' })
  status: CreditCardInstallmentStatus;
}
