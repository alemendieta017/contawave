import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { BalanceUpdateService } from '../application/services/balance-update.service';
import { EnsurePeriodService } from '../application/services/ensure-period.service';
import { PeriodBalanceQueryPort } from '../application/ports/period-balance-query.port';
import { UpdatePeriodUseCase } from '../application/use-cases/update-period.use-case';
import { AccountPeriodBalanceRepository } from '../domain/repositories/account-period-balance.repository';
import { PeriodRepository } from '../domain/repositories/period.repository';
import { PeriodController } from './http/period.controller';
import { AccountPeriodBalanceEntity } from './persistence/entities/account-period-balance.entity';
import { PeriodEntity } from './persistence/entities/period.entity';
import { TypeOrmPeriodBalanceQuery } from './persistence/queries/typeorm-period-balance.query';
import { TypeOrmAccountPeriodBalanceRepository } from './persistence/repositories/typeorm-account-period-balance.repository';
import { TypeOrmPeriodRepository } from './persistence/repositories/typeorm-period.repository';

@Module({
  imports: [TypeOrmModule.forFeature([PeriodEntity, AccountPeriodBalanceEntity]), AuthModule],
  controllers: [PeriodController],
  providers: [
    BalanceUpdateService,
    EnsurePeriodService,
    UpdatePeriodUseCase,
    TypeOrmPeriodRepository,
    {
      provide: PeriodRepository,
      useExisting: TypeOrmPeriodRepository,
    },
    TypeOrmAccountPeriodBalanceRepository,
    {
      provide: AccountPeriodBalanceRepository,
      useExisting: TypeOrmAccountPeriodBalanceRepository,
    },
    TypeOrmPeriodBalanceQuery,
    {
      provide: PeriodBalanceQueryPort,
      useExisting: TypeOrmPeriodBalanceQuery,
    },
  ],
  exports: [
    BalanceUpdateService,
    EnsurePeriodService,
    UpdatePeriodUseCase,
    PeriodRepository,
    AccountPeriodBalanceRepository,
    PeriodBalanceQueryPort,
  ],
})
export class PeriodsModule {}
