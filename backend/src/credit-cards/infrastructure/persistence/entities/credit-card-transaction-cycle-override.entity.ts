import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { CreditCardEntity } from './credit-card.entity';

@Entity('credit_card_transaction_cycle_overrides')
@Index(['transactionId'], { unique: true })
@Index(['creditCardId', 'targetStatementPeriod'])
export class CreditCardTransactionCycleOverrideEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'credit_card_id', type: 'uuid' })
  creditCardId: string;

  @ManyToOne(() => CreditCardEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'credit_card_id' })
  creditCard: CreditCardEntity;

  @Column({ name: 'transaction_id', type: 'uuid' })
  transactionId: string;

  @ManyToOne(() => TransactionEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'transaction_id' })
  transaction: TransactionEntity;

  @Column({ name: 'target_statement_period', type: 'varchar', length: 7 })
  targetStatementPeriod: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;
}
