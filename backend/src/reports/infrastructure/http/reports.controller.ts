import { BadRequestException, Controller, Get, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { CashFlowStatementForecastReport } from '@sistema-contable/shared';
import type { Response } from 'express';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { BalanceSheetUseCase } from '../../application/use-cases/balance-sheet.use-case';
import { CashFlowStatementForecastUseCase } from '../../application/use-cases/cash-flow-statement.use-case';
import { ExportExcelService } from '../../application/services/export-excel.service';
import { IncomeStatementForecastUseCase } from '../../application/use-cases/income-statement-forecast.use-case';
import { IncomeStatementUseCase } from '../../application/use-cases/income-statement.use-case';
import { NetWorthEvolutionUseCase } from '../../application/use-cases/net-worth-evolution.use-case';
import { ReconstructBalancesUseCase } from '../../application/use-cases/reconstruct-balances.use-case';

interface AuthenticatedUser {
  id: string;
}

@Controller('api/reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(
    private readonly exportExcelService: ExportExcelService,
    private readonly reconstructBalancesUseCase: ReconstructBalancesUseCase,
    private readonly balanceSheetUseCase: BalanceSheetUseCase,
    private readonly incomeStatementUseCase: IncomeStatementUseCase,
    private readonly incomeStatementForecastUseCase: IncomeStatementForecastUseCase,
    private readonly cashFlowStatementForecastUseCase: CashFlowStatementForecastUseCase,
    private readonly netWorthEvolutionUseCase: NetWorthEvolutionUseCase,
  ) {}

  @Get('net-worth-evolution')
  async getNetWorthEvolution(
    @CurrentUser() user: AuthenticatedUser,
    @Query('startPeriod') startPeriod?: string,
    @Query('endPeriod') endPeriod?: string,
  ) {
    return this.netWorthEvolutionUseCase.execute(user.id, {
      startPeriod,
      endPeriod,
    });
  }

  @Get('excel')
  async getExcel(@CurrentUser() user: AuthenticatedUser, @Res() res: Response) {
    const buffer = await this.exportExcelService.execute(user.id);
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader('Content-Disposition', 'attachment; filename="RegistroContable.xlsx"');
    res.end(buffer);
  }

  @Post('reconstruct-balances')
  async reconstructBalances(@CurrentUser() user: AuthenticatedUser) {
    return this.reconstructBalancesUseCase.execute(user.id);
  }

  @Get('balance-sheet')
  async getBalanceSheet(
    @CurrentUser() user: AuthenticatedUser,
    @Query('mode') mode?: 'period' | 'date' | 'comparative',
    @Query('periodId') periodId?: string,
    @Query('date') date?: string,
    @Query('periodIds') periodIds?: string | string[],
    @Query('periodIds[]') periodIdsArray?: string | string[],
    @Query('depth') depth?: string,
  ) {
    const activeMode = mode || 'period';
    let pIds: string[] | undefined = undefined;
    const rawIds = periodIds !== undefined ? periodIds : periodIdsArray;
    if (rawIds !== undefined) {
      pIds = Array.isArray(rawIds) ? rawIds : [rawIds];
    }
    const parsedDepth = depth !== undefined ? Number(depth) : undefined;

    return this.balanceSheetUseCase.execute(user.id, {
      mode: activeMode,
      periodId,
      date,
      periodIds: pIds,
      depth: parsedDepth,
    });
  }

  @Get('income-statement')
  async getIncomeStatement(
    @CurrentUser() user: AuthenticatedUser,
    @Query('periodId') periodId: string,
    @Query('mode') mode?: 'real' | 'projected',
  ) {
    if (!periodId) {
      throw new BadRequestException('periodId is required');
    }
    const activeMode = mode === 'projected' ? 'projected' : 'real';
    return this.incomeStatementUseCase.execute(user.id, periodId, activeMode);
  }

  @Get('income-statement/real-vs-projected')
  async getIncomeStatementRealVsProjected(
    @CurrentUser() user: AuthenticatedUser,
    @Query('startPeriod') startPeriod?: string,
    @Query('fiscalYearId') fiscalYearId?: string,
    @Query('rolling') rolling?: string,
    @Query('months') months?: string,
  ) {
    const targetStart = startPeriod || fiscalYearId;
    const isRolling = rolling === undefined || rolling === 'true';
    const parsedMonths = months ? Math.min(24, Math.max(1, parseInt(months, 10))) : 12;
    return this.incomeStatementForecastUseCase.execute(
      user.id,
      targetStart,
      isRolling,
      undefined,
      parsedMonths,
    );
  }

  @Get('cash-flow/real-vs-projected')
  async getCashFlowRealVsProjected(
    @CurrentUser() user: AuthenticatedUser,
    @Query('startPeriod') startPeriod?: string,
    @Query('fiscalYearId') fiscalYearId?: string,
    @Query('rolling') rolling?: string,
    @Query('months') months?: string,
  ): Promise<CashFlowStatementForecastReport> {
    const targetStart = startPeriod || fiscalYearId;
    const isRolling = rolling === undefined || rolling === 'true';
    const parsedMonths = months ? Math.min(24, Math.max(1, parseInt(months, 10))) : 12;
    return this.cashFlowStatementForecastUseCase.execute(
      user.id,
      targetStart,
      isRolling,
      undefined,
      parsedMonths,
    );
  }
}
