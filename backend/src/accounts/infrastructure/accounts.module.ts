import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { PeriodsModule } from '../../periods/infrastructure/periods.module';
import { AdjustAccountBalanceUseCase } from '../application/use-cases/adjust-account-balance.use-case';
import { CreateAccountUseCase } from '../application/use-cases/create-account.use-case';
import { DeleteAccountUseCase } from '../application/use-cases/delete-account.use-case';
import { GetAccountsSummaryUseCase } from '../application/use-cases/get-accounts-summary.use-case';
import { AccountsSummaryQueryPort } from '../application/ports/accounts-summary-query.port';
import { UpdateAccountUseCase } from '../application/use-cases/update-account.use-case';
import { AccountRepository } from '../domain/repositories/account.repository';
import { AccountController } from './http/account.controller';
import { AccountEntity } from './persistence/entities/account.entity';
import { TypeOrmAccountsSummaryQuery } from './persistence/queries/typeorm-accounts-summary.query';
import { TypeOrmAccountRepository } from './persistence/repositories/typeorm-account.repository';

@Module({
  imports: [TypeOrmModule.forFeature([AccountEntity]), PeriodsModule, CurrenciesModule, AuthModule],
  controllers: [AccountController],
  providers: [
    CreateAccountUseCase,
    GetAccountsSummaryUseCase,
    UpdateAccountUseCase,
    DeleteAccountUseCase,
    AdjustAccountBalanceUseCase,
    TypeOrmAccountRepository,
    {
      provide: AccountRepository,
      useExisting: TypeOrmAccountRepository,
    },
    TypeOrmAccountsSummaryQuery,
    {
      provide: AccountsSummaryQueryPort,
      useExisting: TypeOrmAccountsSummaryQuery,
    },
  ],
  exports: [
    AccountRepository,
    AccountsSummaryQueryPort,
    CreateAccountUseCase,
    GetAccountsSummaryUseCase,
    UpdateAccountUseCase,
    DeleteAccountUseCase,
    AdjustAccountBalanceUseCase,
  ],
})
export class AccountsModule {}
