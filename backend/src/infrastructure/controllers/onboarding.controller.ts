import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  CompleteOnboardingRequestSchema,
  CompleteOnboardingResponse,
} from '@sistema-contable/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserEntity } from '../database/entities/user.entity';
import { CompleteOnboardingUseCase } from '../../application/onboarding/complete-onboarding.use-case';

@Controller('api/v1/onboarding')
@UseGuards(JwtAuthGuard)
export class OnboardingController {
  constructor(private readonly completeOnboardingUseCase: CompleteOnboardingUseCase) {}

  @Post('complete')
  @HttpCode(HttpStatus.CREATED)
  async complete(
    @CurrentUser() user: UserEntity,
    @Body() body: unknown,
  ): Promise<CompleteOnboardingResponse> {
    const parsed = CompleteOnboardingRequestSchema.safeParse(body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      throw new BadRequestException({
        message: firstIssue?.message || 'Datos de onboarding inválidos',
        issues: parsed.error.issues,
      });
    }

    return this.completeOnboardingUseCase.execute(user.id, parsed.data);
  }
}
