import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountsModule } from '../../accounts/infrastructure/accounts.module';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { PeriodsModule } from '../../periods/infrastructure/periods.module';
import { CreateTransactionUseCase } from '../application/use-cases/create-transaction.use-case';
import { DeleteTransactionUseCase } from '../application/use-cases/delete-transaction.use-case';
import { CreditCardReviewPort } from '../application/ports/credit-card-review.port';
import { LedgerQueryPort } from '../application/ports/ledger-query.port';
import { SystemAccountService } from '../application/services/system-account.service';
import { UpdateTransactionUseCase } from '../application/use-cases/update-transaction.use-case';
import { LedgerRepository } from '../domain/repositories/ledger.repository';
import { LedgerController } from './http/ledger.controller';
import { JournalEntryEntity } from './persistence/entities/journal-entry.entity';
import { TransactionEntity } from './persistence/entities/transaction.entity';
import { TypeOrmCreditCardReviewAdapter } from './persistence/adapters/typeorm-credit-card-review.adapter';
import { TypeOrmLedgerQuery } from './persistence/queries/typeorm-ledger.query';
import { TypeOrmLedgerRepository } from './persistence/repositories/typeorm-ledger.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([TransactionEntity, JournalEntryEntity]),
    PeriodsModule,
    CurrenciesModule,
    AccountsModule,
    AuthModule,
  ],
  controllers: [LedgerController],
  providers: [
    CreateTransactionUseCase,
    UpdateTransactionUseCase,
    DeleteTransactionUseCase,
    SystemAccountService,
    TypeOrmLedgerRepository,
    {
      provide: LedgerRepository,
      useExisting: TypeOrmLedgerRepository,
    },
    TypeOrmLedgerQuery,
    {
      provide: LedgerQueryPort,
      useExisting: TypeOrmLedgerQuery,
    },
    TypeOrmCreditCardReviewAdapter,
    {
      provide: CreditCardReviewPort,
      useExisting: TypeOrmCreditCardReviewAdapter,
    },
  ],
  exports: [
    LedgerRepository,
    LedgerQueryPort,
    CreditCardReviewPort,
    SystemAccountService,
    CreateTransactionUseCase,
    UpdateTransactionUseCase,
    DeleteTransactionUseCase,
  ],
})
export class LedgerModule {}
