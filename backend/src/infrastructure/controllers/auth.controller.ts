import {
  Controller,
  Post,
  Get,
  Body,
  HttpCode,
  HttpStatus,
  UseGuards,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { AuthService } from '../auth/auth.service';
import type { RefreshTokenMetadata } from '../../application/auth/refresh-token.service';
import {
  REFRESH_COOKIE_NAME,
  setRefreshCookie,
  clearRefreshCookie,
} from '../auth/auth-cookie.helper';
import { RegisterDto } from '../auth/dto/register.dto';
import { LoginDto } from '../auth/dto/login.dto';
import { ChangePasswordDto } from '../auth/dto/change-password.dto';
import { ForgotPasswordDto } from '../auth/dto/forgot-password.dto';
import { ResetPasswordDto } from '../auth/dto/reset-password.dto';
import { GoogleAuthDto } from '../auth/dto/google-auth.dto';
import { SetPasswordDto } from '../auth/dto/set-password.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserEntity } from '../database/entities/user.entity';

@Controller(['api/v1/auth', 'api/auth'])
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private extractMeta(req: Request): RefreshTokenMetadata {
    const userAgentHeader = req.headers['user-agent'];
    return {
      userAgent: Array.isArray(userAgentHeader) ? userAgentHeader[0] : userAgentHeader,
      ipAddress: req.ip,
    };
  }

  @Post('register')
  async register(
    @Body() body: RegisterDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { access_token, user, rawRefreshToken } = await this.authService.register(
      body,
      this.extractMeta(req),
    );
    setRefreshCookie(res, rawRefreshToken);
    return { access_token, user };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { access_token, user, rawRefreshToken } = await this.authService.login(
      body,
      this.extractMeta(req),
    );
    setRefreshCookie(res, rawRefreshToken);
    return { access_token, user };
  }

  @Post('google')
  @HttpCode(HttpStatus.OK)
  async googleLogin(
    @Body() body: GoogleAuthDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { access_token, user, rawRefreshToken } = await this.authService.loginWithGoogle(
      body.idToken,
      this.extractMeta(req),
    );
    setRefreshCookie(res, rawRefreshToken);
    return { access_token, user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;

    try {
      const { access_token, user, rawRefreshToken } = await this.authService.refreshSession(
        rawToken,
        this.extractMeta(req),
      );
      setRefreshCookie(res, rawRefreshToken);
      return { access_token, user };
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        clearRefreshCookie(res);
      }
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
    const result = await this.authService.logout(rawToken);
    clearRefreshCookie(res);
    return result;
  }

  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logoutAll(@CurrentUser() user: UserEntity, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.logoutAll(user.id);
    clearRefreshCookie(res);
    return result;
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async me(@CurrentUser() user: UserEntity) {
    return this.authService.getProfile(user);
  }

  @Post('change-password')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @CurrentUser() user: UserEntity,
    @Body() body: ChangePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { message, rawRefreshToken } = await this.authService.changePassword(
      user.id,
      body,
      this.extractMeta(req),
    );
    setRefreshCookie(res, rawRefreshToken);
    return { message };
  }

  @Post('set-password')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async setPassword(@CurrentUser() user: UserEntity, @Body() body: SetPasswordDto) {
    return this.authService.setPassword(user.id, body.newPassword);
  }

  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() body: ForgotPasswordDto) {
    return this.authService.requestForgotPassword(body);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() body: ResetPasswordDto) {
    return this.authService.resetPassword(body);
  }
}
