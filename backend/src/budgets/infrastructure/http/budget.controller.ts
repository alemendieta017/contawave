import { Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import {
  ApplyBudgetDriverRequest,
  BaselineActualsRequest,
  BatchUpdateBudgetMatrixRequest,
  ExtendBudgetMatrixRequest,
  TransferBudgetFundsRequest,
  UpdateBudgetMatrixRequest,
} from '@sistema-contable/shared';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { ApplyBudgetDriverUseCase } from '../../application/use-cases/apply-budget-driver.use-case';
import { CopyPreviousBudgetUseCase } from '../../application/use-cases/copy-previous-budget.use-case';
import { DeleteBudgetMatrixRowUseCase } from '../../application/use-cases/delete-budget-matrix-row.use-case';
import { ExtendBudgetMatrixUseCase } from '../../application/use-cases/extend-budget-matrix.use-case';
import { GetBudgetControlUseCase } from '../../application/use-cases/get-budget-control.use-case';
import { GetBudgetDetailUseCase } from '../../application/use-cases/get-budget-detail.use-case';
import { GetBudgetExecutionUseCase } from '../../application/use-cases/get-budget-execution.use-case';
import { GetBudgetMatrixUseCase } from '../../application/use-cases/get-budget-matrix.use-case';
import { GetBudgetsSummaryUseCase } from '../../application/use-cases/get-budgets-summary.use-case';
import { GetPriorYearActualsUseCase } from '../../application/use-cases/get-prior-year-actuals.use-case';
import { ReplicateBudgetItemUseCase } from '../../application/use-cases/replicate-budget-item.use-case';
import { TransferBudgetFundsUseCase } from '../../application/use-cases/transfer-budget-funds.use-case';
import { UpdateBudgetItemsUseCase } from '../../application/use-cases/update-budget-items.use-case';
import { UpdateBudgetMatrixUseCase } from '../../application/use-cases/update-budget-matrix.use-case';
import { BudgetRepository } from '../../domain/repositories/budget.repository';
import { ReplicateBudgetItemDto } from './dto/replicate-budget-item.dto';
import { SetBudgetDto } from './dto/set-budget.dto';
import { UpdateBudgetDto } from './dto/update-budget.dto';

interface AuthenticatedUser {
  id: string;
}

@Controller('api/budgets')
@UseGuards(JwtAuthGuard)
export class BudgetController {
  constructor(
    private readonly getBudgetsSummaryUseCase: GetBudgetsSummaryUseCase,
    private readonly getBudgetDetailUseCase: GetBudgetDetailUseCase,
    private readonly updateBudgetItemsUseCase: UpdateBudgetItemsUseCase,
    private readonly replicateBudgetItemUseCase: ReplicateBudgetItemUseCase,
    private readonly getBudgetExecutionUseCase: GetBudgetExecutionUseCase,
    private readonly copyPreviousBudgetUseCase: CopyPreviousBudgetUseCase,
    private readonly getBudgetMatrixUseCase: GetBudgetMatrixUseCase,
    private readonly updateBudgetMatrixUseCase: UpdateBudgetMatrixUseCase,
    private readonly extendBudgetMatrixUseCase: ExtendBudgetMatrixUseCase,
    private readonly deleteBudgetMatrixRowUseCase: DeleteBudgetMatrixRowUseCase,
    private readonly applyBudgetDriverUseCase: ApplyBudgetDriverUseCase,
    private readonly getPriorYearActualsUseCase: GetPriorYearActualsUseCase,
    private readonly getBudgetControlUseCase: GetBudgetControlUseCase,
    private readonly transferBudgetFundsUseCase: TransferBudgetFundsUseCase,
    private readonly budgetRepository: BudgetRepository,
  ) {}

  @Get('matrix')
  async getBudgetMatrix(
    @CurrentUser() user: AuthenticatedUser,
    @Query('startPeriod') startPeriod?: string,
    @Query('months') months?: string,
    @Query('categoryId') categoryId?: string,
    @Query('fiscalYearId') fiscalYearId?: string,
  ) {
    const periodArg = startPeriod || fiscalYearId;
    return this.getBudgetMatrixUseCase.execute(user.id, periodArg, months, categoryId);
  }

  @Put('matrix/batch-update')
  async updateBudgetMatrix(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: BatchUpdateBudgetMatrixRequest | UpdateBudgetMatrixRequest,
  ) {
    return this.updateBudgetMatrixUseCase.execute(user.id, body);
  }

  @Post('matrix/extend')
  async extendBudgetMatrix(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ExtendBudgetMatrixRequest,
  ) {
    return this.extendBudgetMatrixUseCase.execute(user.id, body);
  }

  @Delete('matrix/row')
  async deleteBudgetMatrixRow(
    @CurrentUser() user: AuthenticatedUser,
    @Query('fiscalYearId') fiscalYearId: string,
    @Query('accountId') accountId: string,
    @Query('subRowId') subRowId?: string,
  ) {
    return this.deleteBudgetMatrixRowUseCase.execute(user.id, fiscalYearId, accountId, subRowId);
  }

  @Post('matrix/apply-driver')
  async applyBudgetDriver(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ApplyBudgetDriverRequest,
  ) {
    return this.applyBudgetDriverUseCase.execute(user.id, body);
  }

  @Post('matrix/baseline-actuals')
  async getPriorYearActuals(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: BaselineActualsRequest,
  ) {
    return this.getPriorYearActualsUseCase.execute(user.id, body);
  }

  @Get('control')
  async getBudgetControl(
    @CurrentUser() user: AuthenticatedUser,
    @Query('periodId') periodId: string,
  ) {
    return this.getBudgetControlUseCase.execute(user.id, periodId);
  }

  @Post('control/transfer')
  async transferBudgetFunds(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: TransferBudgetFundsRequest,
  ) {
    return this.transferBudgetFundsUseCase.execute(user.id, body);
  }

  @Get('summary')
  async summary(@CurrentUser() user: AuthenticatedUser, @Query('period') period: string) {
    const activePeriod = period || new Date().toISOString().substring(0, 7);
    return this.getBudgetsSummaryUseCase.execute(user.id, activePeriod);
  }

  @Get('by-period/:periodId')
  async getBudgetDetail(
    @CurrentUser() user: AuthenticatedUser,
    @Param('periodId') periodId: string,
  ) {
    return this.getBudgetDetailUseCase.execute(user.id, periodId);
  }

  @Put('by-period/:periodId/items')
  async updateBudgetItems(
    @CurrentUser() user: AuthenticatedUser,
    @Param('periodId') periodId: string,
    @Body() body: UpdateBudgetDto,
  ) {
    return this.updateBudgetItemsUseCase.execute(user.id, periodId, body);
  }

  @Post('by-period/:periodId/copy-previous')
  async copyPreviousBudget(
    @CurrentUser() user: AuthenticatedUser,
    @Param('periodId') periodId: string,
  ) {
    return this.copyPreviousBudgetUseCase.execute(user.id, periodId);
  }

  @Post('replicate')
  async replicateBudgetItem(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: ReplicateBudgetItemDto,
  ) {
    return this.replicateBudgetItemUseCase.execute(user.id, body);
  }

  @Get('execution-report')
  async getBudgetExecution(
    @CurrentUser() user: AuthenticatedUser,
    @Query('periodId') periodId: string,
  ) {
    return this.getBudgetExecutionUseCase.execute(user.id, periodId);
  }

  @Post()
  async setBudget(@CurrentUser() user: AuthenticatedUser, @Body() body: SetBudgetDto) {
    return this.budgetRepository.upsertLegacyBudgetLimit(
      user.id,
      body.accountId,
      body.limit,
      body.period,
    );
  }
}
