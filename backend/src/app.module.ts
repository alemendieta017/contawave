import { Module } from '@nestjs/common';
import { DatabaseModule } from './infrastructure/database/database.module';
import { CurrenciesModule } from './infrastructure/currencies/currencies.module';
import { AuthModule } from './infrastructure/auth/auth.module';
import { LedgerModule } from './infrastructure/ledger/ledger.module';
import { BudgetModule } from './infrastructure/budgets/budget.module';
import { ReportsModule } from './infrastructure/reports/reports.module';
import { BackupModule } from './infrastructure/backup/backup.module';
import { CommitmentsModule } from './infrastructure/commitments/commitments.module';
import { LoansModule } from './infrastructure/loans/loans.module';
import { CreditCardsModule } from './infrastructure/credit-cards/credit-cards.module';
import { OnboardingModule } from './infrastructure/onboarding/onboarding.module';
import { DashboardModule } from './infrastructure/dashboard/dashboard.module';

import { DangerZoneModule } from './infrastructure/danger-zone/danger-zone.module';

@Module({
  imports: [
    DatabaseModule,
    CurrenciesModule,
    AuthModule,
    LedgerModule,
    BudgetModule,
    ReportsModule,
    CommitmentsModule,
    LoansModule,
    CreditCardsModule,
    OnboardingModule,
    DashboardModule,
    BackupModule,
    DangerZoneModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
