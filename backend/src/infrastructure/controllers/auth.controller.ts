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
import {
  RefreshTokenMetadata,
  RefreshTokenService,
} from '../../application/auth/refresh-token.service';
import { RegisterDto } from '../auth/dto/register.dto';
import { LoginDto } from '../auth/dto/login.dto';
import { ChangePasswordDto } from '../auth/dto/change-password.dto';
import { ForgotPasswordDto } from '../auth/dto/forgot-password.dto';
import { ResetPasswordDto } from '../auth/dto/reset-password.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserEntity } from '../database/entities/user.entity';

@Controller(['api/v1/auth', 'api/auth'])
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly refreshTokenService: RefreshTokenService,
  ) {}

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
    res.cookie(
      this.refreshTokenService.getCookieName(),
      rawRefreshToken,
      this.refreshTokenService.getCookieOptions(),
    );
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
    res.cookie(
      this.refreshTokenService.getCookieName(),
      rawRefreshToken,
      this.refreshTokenService.getCookieOptions(),
    );
    return { access_token, user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookieName = this.refreshTokenService.getCookieName();
    const rawToken = req.cookies?.[cookieName] as string | undefined;

    try {
      const { access_token, user, rawRefreshToken } = await this.authService.refreshSession(
        rawToken,
        this.extractMeta(req),
      );
      res.cookie(cookieName, rawRefreshToken, this.refreshTokenService.getCookieOptions());
      return { access_token, user };
    } catch (err) {
      if (err instanceof UnauthorizedException) {
        res.clearCookie(cookieName, this.refreshTokenService.getClearCookieOptions());
      }
      throw err;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const cookieName = this.refreshTokenService.getCookieName();
    const rawToken = req.cookies?.[cookieName] as string | undefined;
    const result = await this.authService.logout(rawToken);
    res.clearCookie(cookieName, this.refreshTokenService.getClearCookieOptions());
    return result;
  }

  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logoutAll(@CurrentUser() user: UserEntity, @Res({ passthrough: true }) res: Response) {
    const result = await this.authService.logoutAll(user.id);
    res.clearCookie(
      this.refreshTokenService.getCookieName(),
      this.refreshTokenService.getClearCookieOptions(),
    );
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
  async changePassword(@CurrentUser() user: UserEntity, @Body() body: ChangePasswordDto) {
    return this.authService.changePassword(user.id, body);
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
