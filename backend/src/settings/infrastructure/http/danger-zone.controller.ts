import { Body, Controller, Post, Res, UseGuards } from '@nestjs/common';
import { DangerZoneResponse } from '@sistema-contable/shared';
import type { Response } from 'express';
import { User } from '../../../auth/domain/models/user.model';
import { clearRefreshCookie } from '../../../auth/infrastructure/http/helpers/auth-cookie.helper';
import { CurrentUser } from '../../../auth/infrastructure/http/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/guards/jwt-auth.guard';
import { DeleteUserAccountUseCase } from '../../application/use-cases/delete-account.use-case';
import { FactoryResetUseCase } from '../../application/use-cases/factory-reset.use-case';
import { DeleteAccountDto, FactoryResetDto } from './dto/danger-zone.dto';

@Controller(['api/v1/danger-zone', 'api/danger-zone'])
@UseGuards(JwtAuthGuard)
export class DangerZoneController {
  constructor(
    private readonly factoryResetUseCase: FactoryResetUseCase,
    private readonly deleteAccountUseCase: DeleteUserAccountUseCase,
  ) {}

  @Post('reset-data')
  async resetData(
    @CurrentUser() user: User,
    @Body() dto: FactoryResetDto,
  ): Promise<DangerZoneResponse> {
    return this.factoryResetUseCase.execute(user, dto);
  }

  @Post('delete-account')
  async deleteAccount(
    @CurrentUser() user: User,
    @Body() dto: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DangerZoneResponse> {
    const result = await this.deleteAccountUseCase.execute(user, dto);
    clearRefreshCookie(res);
    return result;
  }
}
