import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { UserEntity } from '../../../../auth/infrastructure/persistence/entities/user.entity';
import { CurrencyEntity } from './currency.entity';

@Entity('user_currency_rates')
@Index('IDX_user_currency_rates_user_currency', ['userId', 'currencyId'], { unique: true })
export class UserCurrencyRateEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_user_currency_rates_user_id' })
  user?: UserEntity;

  @Column({ name: 'currency_id', type: 'uuid' })
  currencyId: string;

  @ManyToOne(() => CurrencyEntity, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'currency_id',
    foreignKeyConstraintName: 'FK_user_currency_rates_currency_id',
  })
  currency?: CurrencyEntity;

  @Column({ name: 'rate_to_base', type: 'decimal', precision: 18, scale: 6 })
  rateToBase: number;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt: Date;
}
