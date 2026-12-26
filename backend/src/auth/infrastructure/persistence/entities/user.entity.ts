import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { CurrencyEntity } from '../../../../currencies/infrastructure/persistence/entities/currency.entity';

@Entity('users')
export class UserEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'full_name', default: '' })
  fullName: string;

  @Column({ unique: true })
  email: string;

  @Column({ name: 'password_hash', type: 'varchar', nullable: true })
  passwordHash: string | null;

  @Column({ name: 'google_id', type: 'varchar', unique: true, nullable: true })
  googleId: string | null;

  @Column({ name: 'avatar_url', type: 'varchar', nullable: true })
  avatarUrl: string | null;

  @Column({ name: 'is_onboarded', type: 'boolean', default: false })
  isOnboarded: boolean;

  @Column({ name: 'base_currency_id', type: 'uuid', nullable: true })
  baseCurrencyId: string | null;

  @ManyToOne(() => CurrencyEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'base_currency_id', foreignKeyConstraintName: 'FK_users_base_currency_id' })
  baseCurrency?: CurrencyEntity | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamp with time zone' })
  updatedAt: Date;
}
