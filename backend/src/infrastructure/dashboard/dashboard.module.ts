import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TransactionEntity } from '../database/entities/transaction.entity';
import { PeriodEntity } from '../database/entities/period.entity';
import { AuthModule } from '../auth/auth.module';
import { CurrenciesModule } from '../currencies/currencies.module';
import { LedgerModule } from '../ledger/ledger.module';
import { ReportsModule } from '../reports/reports.module';
import { BudgetModule } from '../budgets/budget.module';
import { CommitmentsModule } from '../commitments/commitments.module';
import { LoansModule } from '../loans/loans.module';
import { CreditCardsModule } from '../credit-cards/credit-cards.module';
import { GetDashboardSummaryUseCase } from '../../application/dashboard/get-dashboard-summary.use-case';
import { DashboardController } from '../controllers/dashboard.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([TransactionEntity, PeriodEntity]),
    AuthModule,
    CurrenciesModule,
    LedgerModule,
    ReportsModule,
    BudgetModule,
    CommitmentsModule,
    LoansModule,
    CreditCardsModule,
  ],
  providers: [GetDashboardSummaryUseCase],
  controllers: [DashboardController],
})
export class DashboardModule {}
