import { Module } from '@nestjs/common';
import { AccountsModule } from '../../accounts/infrastructure/accounts.module';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { BudgetsModule } from '../../budgets/infrastructure/budgets.module';
import { CommitmentsModule } from '../../commitments/infrastructure/commitments.module';
import { CreditCardsModule } from '../../credit-cards/infrastructure/credit-cards.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { LedgerModule } from '../../ledger/infrastructure/ledger.module';
import { LoansModule } from '../../loans/infrastructure/loans.module';
import { PeriodsModule } from '../../periods/infrastructure/periods.module';
import { ReportsModule } from '../../reports/infrastructure/reports.module';
import { GetDashboardSummaryUseCase } from '../application/use-cases/get-dashboard-summary.use-case';
import { DashboardQueryPort } from '../application/ports/dashboard-query.port';
import { DashboardController } from './http/dashboard.controller';
import { TypeOrmDashboardQuery } from './persistence/queries/typeorm-dashboard.query';

@Module({
  imports: [
    AuthModule,
    CurrenciesModule,
    AccountsModule,
    PeriodsModule,
    LedgerModule,
    ReportsModule,
    BudgetsModule,
    CommitmentsModule,
    LoansModule,
    CreditCardsModule,
  ],
  controllers: [DashboardController],
  providers: [
    GetDashboardSummaryUseCase,
    TypeOrmDashboardQuery,
    {
      provide: DashboardQueryPort,
      useExisting: TypeOrmDashboardQuery,
    },
  ],
  exports: [GetDashboardSummaryUseCase, DashboardQueryPort],
})
export class DashboardModule {}
