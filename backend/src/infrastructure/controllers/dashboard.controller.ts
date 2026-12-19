import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DashboardSummaryResponse } from '@sistema-contable/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserEntity } from '../database/entities/user.entity';
import { GetDashboardSummaryUseCase } from '../../application/dashboard/get-dashboard-summary.use-case';

@Controller('api/dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly getDashboardSummaryUseCase: GetDashboardSummaryUseCase) {}

  @Get('summary')
  async getSummary(
    @CurrentUser() user: UserEntity,
    @Query('period') period?: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ): Promise<DashboardSummaryResponse> {
    const parsedOffset = timezoneOffset !== undefined ? Number(timezoneOffset) : 0;
    return this.getDashboardSummaryUseCase.execute(user.id, period, parsedOffset);
  }
}
