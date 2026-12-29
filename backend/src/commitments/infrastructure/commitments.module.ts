import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountsModule } from '../../accounts/infrastructure/accounts.module';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { LedgerModule } from '../../ledger/infrastructure/ledger.module';
import { CommitmentCashFlowAdapter } from '../application/adapters/commitment-cash-flow.adapter';
import { ContactsUseCase } from '../application/use-cases/contacts.use-case';
import { CreateCommitmentUseCase } from '../application/use-cases/create-commitment.use-case';
import { DeleteCommitmentSettlementUseCase } from '../application/use-cases/delete-commitment-settlement.use-case';
import { DeleteCommitmentUseCase } from '../application/use-cases/delete-commitment.use-case';
import { ForgiveCommitmentInstallmentUseCase } from '../application/use-cases/forgive-commitment-installment.use-case';
import { GetCommitmentsUseCase } from '../application/use-cases/get-commitments.use-case';
import { ManageCommitmentInstallmentsUseCase } from '../application/use-cases/manage-commitment-installments.use-case';
import { RescheduleCommitmentInstallmentUseCase } from '../application/use-cases/reschedule-commitment-installment.use-case';
import { SettleCommitmentInstallmentUseCase } from '../application/use-cases/settle-commitment-installment.use-case';
import { UpdateCommitmentUseCase } from '../application/use-cases/update-commitment.use-case';
import { CommitmentRepository } from '../domain/repositories/commitment.repository';
import { ContactRepository } from '../domain/repositories/contact.repository';
import { CommitmentController } from './http/commitment.controller';
import { ContactController } from './http/contact.controller';
import { CommitmentInstallmentEntity } from './persistence/entities/commitment-installment.entity';
import { CommitmentSettlementEntity } from './persistence/entities/commitment-settlement.entity';
import { CommitmentEntity } from './persistence/entities/commitment.entity';
import { ContactEntity } from './persistence/entities/contact.entity';
import { TypeOrmCommitmentRepository } from './persistence/repositories/typeorm-commitment.repository';
import { TypeOrmContactRepository } from './persistence/repositories/typeorm-contact.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      ContactEntity,
      CommitmentEntity,
      CommitmentInstallmentEntity,
      CommitmentSettlementEntity,
    ]),
    AuthModule,
    CurrenciesModule,
    AccountsModule,
    LedgerModule,
  ],
  controllers: [ContactController, CommitmentController],
  providers: [
    ContactsUseCase,
    GetCommitmentsUseCase,
    CreateCommitmentUseCase,
    UpdateCommitmentUseCase,
    DeleteCommitmentUseCase,
    ManageCommitmentInstallmentsUseCase,
    SettleCommitmentInstallmentUseCase,
    ForgiveCommitmentInstallmentUseCase,
    RescheduleCommitmentInstallmentUseCase,
    DeleteCommitmentSettlementUseCase,
    CommitmentCashFlowAdapter,
    TypeOrmContactRepository,
    {
      provide: ContactRepository,
      useExisting: TypeOrmContactRepository,
    },
    TypeOrmCommitmentRepository,
    {
      provide: CommitmentRepository,
      useExisting: TypeOrmCommitmentRepository,
    },
  ],
  exports: [
    ContactsUseCase,
    GetCommitmentsUseCase,
    CreateCommitmentUseCase,
    UpdateCommitmentUseCase,
    DeleteCommitmentUseCase,
    ManageCommitmentInstallmentsUseCase,
    SettleCommitmentInstallmentUseCase,
    ForgiveCommitmentInstallmentUseCase,
    RescheduleCommitmentInstallmentUseCase,
    DeleteCommitmentSettlementUseCase,
    CommitmentCashFlowAdapter,
    CommitmentRepository,
    ContactRepository,
  ],
})
export class CommitmentsModule {}
