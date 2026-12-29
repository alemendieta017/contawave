import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  CompleteOnboardingRequestSchema,
  CompleteOnboardingResponse,
} from '@sistema-contable/shared';
import { User } from '../../../auth/domain/models/user.model';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { CompleteOnboardingUseCase } from '../../application/use-cases/complete-onboarding.use-case';

@Controller('api/v1/onboarding')
@UseGuards(JwtAuthGuard)
export class OnboardingController {
  constructor(private readonly completeOnboardingUseCase: CompleteOnboardingUseCase) {}

  @Post('complete')
  @HttpCode(HttpStatus.CREATED)
  async complete(
    @CurrentUser() user: User,
    @Body() body: unknown,
    @Query('timezoneOffset') timezoneOffset?: string,
  ): Promise<CompleteOnboardingResponse> {
    const parsed = CompleteOnboardingRequestSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      throw new BadRequestException({
        message: firstIssue?.message || 'Datos de onboarding inválidos',
        issues: parsed.error.issues,
      });
    }

    const parsedTz =
      timezoneOffset !== undefined &&
      timezoneOffset !== '' &&
      Number.isFinite(Number(timezoneOffset))
        ? Number(timezoneOffset)
        : undefined;

    return this.completeOnboardingUseCase.execute(user.id, parsed.data, parsedTz);
  }
}
