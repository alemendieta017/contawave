import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  UpdateDateColumn,
  Index,
  Check,
} from 'typeorm';
import { CreditCardEntity } from './credit-card.entity';

@Entity('credit_card_payment_plans')
@Index(['creditCardId', 'duePeriod'], { unique: true })
@Check(`"planned_usage" >= 0`)
@Check(`"planned_payment" IS NULL OR "planned_payment" >= 0`)
export class CreditCardPaymentPlanEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'credit_card_id', type: 'uuid' })
  creditCardId: string;

  @ManyToOne(() => CreditCardEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'credit_card_id' })
  creditCard: CreditCardEntity;

  @Column({ name: 'due_period', type: 'varchar', length: 7 })
  duePeriod: string;

  @Column({ name: 'planned_usage', type: 'decimal', precision: 18, scale: 4, default: 0 })
  plannedUsage: number;

  @Column({
    name: 'planned_payment',
    type: 'decimal',
    precision: 18,
    scale: 4,
    nullable: true,
  })
  plannedPayment: number | null;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt: Date;
}
