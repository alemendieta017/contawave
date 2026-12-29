import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DashboardSummaryResponse } from '@sistema-contable/shared';
import { User } from '../../../auth/domain/models/user.model';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { GetDashboardSummaryUseCase } from '../../application/use-cases/get-dashboard-summary.use-case';

@Controller('api/dashboard')
@UseGuards(JwtAuthGuard)
export class DashboardController {
  constructor(private readonly getDashboardSummaryUseCase: GetDashboardSummaryUseCase) {}

  @Get('summary')
  async getSummary(
    @CurrentUser() user: User,
    @Query('period') period?: string,
    @Query('timezoneOffset') timezoneOffset?: string,
  ): Promise<DashboardSummaryResponse> {
    const parsedOffset = timezoneOffset !== undefined ? Number(timezoneOffset) : 0;
    return this.getDashboardSummaryUseCase.execute(user.id, period, parsedOffset);
  }
}
