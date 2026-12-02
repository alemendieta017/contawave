import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  OneToMany,
  CreateDateColumn,
  Index,
} from 'typeorm';
import { TransactionOriginModule } from '@sistema-contable/shared';
import { UserEntity } from './user.entity';
import { JournalEntryEntity } from './journal-entry.entity';

@Entity('transactions')
export class TransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id' })
  userId: string;

  @ManyToOne(() => UserEntity)
  @JoinColumn({ name: 'user_id' })
  user: UserEntity;

  @Column({ name: 'accounting_date', type: 'date' })
  accountingDate: string;

  @Column()
  description: string;

  @Index()
  @Column({ name: 'origin_module', type: 'varchar', length: 30, default: 'MANUAL' })
  originModule: TransactionOriginModule;

  @Column({ name: 'origin_entity_id', type: 'uuid', nullable: true })
  originEntityId: string | null;

  @OneToMany(() => JournalEntryEntity, (entry) => entry.transaction)
  entries: JournalEntryEntity[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;
}
