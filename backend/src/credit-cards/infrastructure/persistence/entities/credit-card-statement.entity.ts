import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  CreditCardBalanceAdjustmentMetaDto,
  CreditCardClosingChargeItemDto,
} from '@sistema-contable/shared';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { CreditCardEntity } from './credit-card.entity';

@Entity('credit_card_statements')
@Index(['creditCardId', 'statementPeriod'], { unique: true })
@Check(`"minimum_payment" IS NULL OR "minimum_payment" >= 0`)
export class CreditCardStatementEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'credit_card_id', type: 'uuid' })
  creditCardId: string;

  @ManyToOne(() => CreditCardEntity, (card) => card.statements, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'credit_card_id' })
  creditCard: CreditCardEntity;

  @Column({ name: 'statement_period', type: 'varchar', length: 7 })
  statementPeriod: string;

  @Column({ name: 'closing_date', type: 'date' })
  closingDate: string;

  @Column({ name: 'due_date', type: 'date' })
  dueDate: string;

  @Column({ name: 'next_closing_date', type: 'date', nullable: true })
  nextClosingDate: string | null;

  @Column({ name: 'next_due_date', type: 'date', nullable: true })
  nextDueDate: string | null;

  @Column({ name: 'minimum_payment', type: 'decimal', precision: 18, scale: 4, nullable: true })
  minimumPayment: number | null;

  @Column({ name: 'closing_charges_json', type: 'jsonb', default: () => `'[]'::jsonb` })
  closingChargesJson: CreditCardClosingChargeItemDto[];

  @Column({ name: 'closing_charges_transaction_id', type: 'uuid', nullable: true })
  closingChargesTransactionId: string | null;

  @ManyToOne(() => TransactionEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'closing_charges_transaction_id' })
  closingChargesTransaction: TransactionEntity | null;

  @Column({ name: 'balance_adjustment_meta_json', type: 'jsonb', nullable: true })
  balanceAdjustmentMetaJson: CreditCardBalanceAdjustmentMetaDto | null;

  @Column({ name: 'balance_adjustment_transaction_id', type: 'uuid', nullable: true })
  balanceAdjustmentTransactionId: string | null;

  @ManyToOne(() => TransactionEntity, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'balance_adjustment_transaction_id' })
  balanceAdjustmentTransaction: TransactionEntity | null;

  @Column({ name: 'closed_at', type: 'timestamp with time zone', nullable: true })
  closedAt: Date | null;

  @Column({ name: 'closed_by_catchup', type: 'boolean', default: false })
  closedByCatchup: boolean;

  @Column({ name: 'needs_review', type: 'boolean', default: false })
  needsReview: boolean;

  @Column({ name: 'last_closed_total', type: 'decimal', precision: 18, scale: 4, nullable: true })
  lastClosedTotal: number | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt: Date;
}
