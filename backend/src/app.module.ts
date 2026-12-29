import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { DatabaseModule } from './shared/infrastructure/database/database.module';
import { DomainExceptionFilter } from './shared/infrastructure/http/filters/domain-exception.filter';
import { CurrenciesModule } from './currencies/infrastructure/currencies.module';
import { AuthModule } from './auth/infrastructure/auth.module';
import { PeriodsModule } from './periods/infrastructure/periods.module';
import { AccountsModule } from './accounts/infrastructure/accounts.module';
import { LedgerModule } from './ledger/infrastructure/ledger.module';
import { CommitmentsModule } from './commitments/infrastructure/commitments.module';
import { LoansModule } from './loans/infrastructure/loans.module';
import { CreditCardsModule } from './credit-cards/infrastructure/credit-cards.module';
import { BudgetsModule } from './budgets/infrastructure/budgets.module';
import { ReportsModule } from './reports/infrastructure/reports.module';
import { DashboardModule } from './dashboard/infrastructure/dashboard.module';
import { OnboardingModule } from './onboarding/infrastructure/onboarding.module';
import { BackupModule } from './backup/infrastructure/backup.module';
import { SettingsModule } from './settings/infrastructure/settings.module';

@Module({
  imports: [
    DatabaseModule,
    CurrenciesModule,
    AuthModule,
    PeriodsModule,
    AccountsModule,
    LedgerModule,
    CommitmentsModule,
    LoansModule,
    CreditCardsModule,
    BudgetsModule,
    ReportsModule,
    DashboardModule,
    OnboardingModule,
    BackupModule,
    SettingsModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_FILTER,
      useClass: DomainExceptionFilter,
    },
  ],
})
export class AppModule {}
