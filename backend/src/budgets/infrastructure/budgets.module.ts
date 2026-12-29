import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CommitmentsModule } from '../../commitments/infrastructure/commitments.module';
import { LedgerModule } from '../../ledger/infrastructure/ledger.module';
import { LoansModule } from '../../loans/infrastructure/loans.module';
import { PeriodsModule } from '../../periods/infrastructure/periods.module';
import { ApplyBudgetDriverUseCase } from '../application/use-cases/apply-budget-driver.use-case';
import { CopyPreviousBudgetUseCase } from '../application/use-cases/copy-previous-budget.use-case';
import { DeleteBudgetMatrixRowUseCase } from '../application/use-cases/delete-budget-matrix-row.use-case';
import { ExtendBudgetMatrixUseCase } from '../application/use-cases/extend-budget-matrix.use-case';
import { GetBudgetControlUseCase } from '../application/use-cases/get-budget-control.use-case';
import { GetBudgetDetailUseCase } from '../application/use-cases/get-budget-detail.use-case';
import { GetBudgetExecutionUseCase } from '../application/use-cases/get-budget-execution.use-case';
import { GetBudgetMatrixUseCase } from '../application/use-cases/get-budget-matrix.use-case';
import { GetBudgetsSummaryUseCase } from '../application/use-cases/get-budgets-summary.use-case';
import { GetPriorYearActualsUseCase } from '../application/use-cases/get-prior-year-actuals.use-case';
import { BudgetAnalyticsQueryPort } from '../application/ports/budget-analytics-query.port';
import { ReplicateBudgetItemUseCase } from '../application/use-cases/replicate-budget-item.use-case';
import { TransferBudgetFundsUseCase } from '../application/use-cases/transfer-budget-funds.use-case';
import { UpdateBudgetItemsUseCase } from '../application/use-cases/update-budget-items.use-case';
import { UpdateBudgetMatrixUseCase } from '../application/use-cases/update-budget-matrix.use-case';
import { BudgetRepository } from '../domain/repositories/budget.repository';
import { BudgetController } from './http/budget.controller';
import { BudgetItemEntity } from './persistence/entities/budget-item.entity';
import { BudgetReassignmentEntity } from './persistence/entities/budget-reassignment.entity';
import { BudgetEntity } from './persistence/entities/budget.entity';
import { TypeOrmBudgetAnalyticsQuery } from './persistence/queries/typeorm-budget-analytics.query';
import { TypeOrmBudgetRepository } from './persistence/repositories/typeorm-budget.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([BudgetEntity, BudgetItemEntity, BudgetReassignmentEntity]),
    AuthModule,
    PeriodsModule,
    LedgerModule,
    CommitmentsModule,
    LoansModule,
  ],
  controllers: [BudgetController],
  providers: [
    GetBudgetsSummaryUseCase,
    GetBudgetDetailUseCase,
    UpdateBudgetItemsUseCase,
    ReplicateBudgetItemUseCase,
    GetBudgetExecutionUseCase,
    CopyPreviousBudgetUseCase,
    GetBudgetMatrixUseCase,
    UpdateBudgetMatrixUseCase,
    ExtendBudgetMatrixUseCase,
    DeleteBudgetMatrixRowUseCase,
    ApplyBudgetDriverUseCase,
    GetPriorYearActualsUseCase,
    GetBudgetControlUseCase,
    TransferBudgetFundsUseCase,
    TypeOrmBudgetRepository,
    {
      provide: BudgetRepository,
      useExisting: TypeOrmBudgetRepository,
    },
    TypeOrmBudgetAnalyticsQuery,
    {
      provide: BudgetAnalyticsQueryPort,
      useExisting: TypeOrmBudgetAnalyticsQuery,
    },
  ],
  exports: [
    GetBudgetsSummaryUseCase,
    GetBudgetDetailUseCase,
    UpdateBudgetItemsUseCase,
    ReplicateBudgetItemUseCase,
    GetBudgetExecutionUseCase,
    CopyPreviousBudgetUseCase,
    GetBudgetMatrixUseCase,
    UpdateBudgetMatrixUseCase,
    ExtendBudgetMatrixUseCase,
    DeleteBudgetMatrixRowUseCase,
    ApplyBudgetDriverUseCase,
    GetPriorYearActualsUseCase,
    GetBudgetControlUseCase,
    TransferBudgetFundsUseCase,
    BudgetRepository,
    BudgetAnalyticsQueryPort,
  ],
})
export class BudgetsModule {}
