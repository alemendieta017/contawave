import { Controller, Post, Body, UseGuards, Res } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserEntity } from '../database/entities/user.entity';
import { FactoryResetDto, DeleteAccountDto } from './dto/danger-zone.dto';
import { FactoryResetUseCase } from '../../application/danger-zone/factory-reset.use-case';
import { DeleteUserAccountUseCase } from '../../application/danger-zone/delete-account.use-case';
import { RefreshTokenService } from '../../application/auth/refresh-token.service';
import { DangerZoneResponse } from '@sistema-contable/shared';

@Controller(['api/v1/danger-zone', 'api/danger-zone'])
@UseGuards(JwtAuthGuard)
export class DangerZoneController {
  constructor(
    private readonly factoryResetUseCase: FactoryResetUseCase,
    private readonly deleteAccountUseCase: DeleteUserAccountUseCase,
    private readonly refreshTokenService: RefreshTokenService,
  ) {}

  @Post('reset-data')
  async resetData(
    @CurrentUser() user: UserEntity,
    @Body() dto: FactoryResetDto,
  ): Promise<DangerZoneResponse> {
    return this.factoryResetUseCase.execute(user, dto);
  }

  @Post('delete-account')
  async deleteAccount(
    @CurrentUser() user: UserEntity,
    @Body() dto: DeleteAccountDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<DangerZoneResponse> {
    const result = await this.deleteAccountUseCase.execute(user, dto);
    res.clearCookie(
      this.refreshTokenService.getCookieName(),
      this.refreshTokenService.getClearCookieOptions(),
    );
    return result;
  }
}
