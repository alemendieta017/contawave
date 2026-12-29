import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CommitmentsModule } from '../../commitments/infrastructure/commitments.module';
import { CreditCardsModule } from '../../credit-cards/infrastructure/credit-cards.module';
import { LoansModule } from '../../loans/infrastructure/loans.module';
import { PeriodsModule } from '../../periods/infrastructure/periods.module';
import { BalanceSheetUseCase } from '../application/use-cases/balance-sheet.use-case';
import { CashFlowStatementForecastUseCase } from '../application/use-cases/cash-flow-statement.use-case';
import { ExportExcelService } from '../application/services/export-excel.service';
import { GetCategoryStatisticsUseCase } from '../application/use-cases/get-category-statistics.use-case';
import { IncomeStatementForecastUseCase } from '../application/use-cases/income-statement-forecast.use-case';
import { IncomeStatementUseCase } from '../application/use-cases/income-statement.use-case';
import { NetWorthEvolutionUseCase } from '../application/use-cases/net-worth-evolution.use-case';
import { ReportsQueryPort } from '../application/ports/reports-query.port';
import { ReconstructBalancesUseCase } from '../application/use-cases/reconstruct-balances.use-case';
import { ReportsController } from './http/reports.controller';
import { TypeOrmReportsQuery } from './persistence/queries/typeorm-reports.query';

@Module({
  imports: [AuthModule, PeriodsModule, CommitmentsModule, LoansModule, CreditCardsModule],
  providers: [
    GetCategoryStatisticsUseCase,
    ExportExcelService,
    ReconstructBalancesUseCase,
    BalanceSheetUseCase,
    IncomeStatementUseCase,
    IncomeStatementForecastUseCase,
    CashFlowStatementForecastUseCase,
    NetWorthEvolutionUseCase,
    TypeOrmReportsQuery,
    {
      provide: ReportsQueryPort,
      useExisting: TypeOrmReportsQuery,
    },
  ],
  controllers: [ReportsController],
  exports: [
    GetCategoryStatisticsUseCase,
    ExportExcelService,
    ReconstructBalancesUseCase,
    BalanceSheetUseCase,
    IncomeStatementUseCase,
    IncomeStatementForecastUseCase,
    CashFlowStatementForecastUseCase,
    NetWorthEvolutionUseCase,
    ReportsQueryPort,
  ],
})
export class ReportsModule {}
