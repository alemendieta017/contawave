import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  EnsurePeriodRequestSchema,
  EnsurePeriodResponse,
  PeriodResponse,
  UpdatePeriodRequestSchema,
} from '@sistema-contable/shared';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { EnsurePeriodService } from '../../application/services/ensure-period.service';
import { UpdatePeriodUseCase } from '../../application/use-cases/update-period.use-case';
import { PeriodRepository } from '../../domain/repositories/period.repository';

@Controller('api/periods')
@UseGuards(JwtAuthGuard)
export class PeriodController {
  constructor(
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly updatePeriodUseCase: UpdatePeriodUseCase,
    private readonly periodRepository: PeriodRepository,
  ) {}

  @Get()
  async listPeriods(@CurrentUser() user: { id: string }): Promise<PeriodResponse[]> {
    const periods = await this.periodRepository.findAllByUserOrdered(user.id);
    return periods.map((period) => ({
      id: period.id!,
      name: period.name,
      startDate: period.startDate,
      endDate: period.endDate,
      status: period.status,
      userId: period.userId,
    }));
  }

  @Post('ensure')
  async ensurePeriod(
    @CurrentUser() user: { id: string },
    @Body() body: unknown,
  ): Promise<EnsurePeriodResponse> {
    const parseResult = EnsurePeriodRequestSchema.safeParse(body);
    if (!parseResult.success) {
      throw new BadRequestException(parseResult.error.message);
    }
    return this.ensurePeriodService.execute(user.id, parseResult.data);
  }

  @Patch(':id')
  async updatePeriod(
    @CurrentUser() user: { id: string },
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<PeriodResponse> {
    const parseResult = UpdatePeriodRequestSchema.safeParse(body);
    if (!parseResult.success) {
      throw new BadRequestException(parseResult.error.message);
    }
    return this.updatePeriodUseCase.execute(user.id, id, parseResult.data);
  }
}
