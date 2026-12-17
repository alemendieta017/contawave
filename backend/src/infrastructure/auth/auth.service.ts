import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import { UserEntity } from '../database/entities/user.entity';
import { PasswordResetTokenEntity } from '../database/entities/password-reset-token.entity';
import { AccountEntity } from '../database/entities/account.entity';
import { EmailService } from '../mail/email.service';
import { UserCurrencyService } from '../../application/currencies/user-currency.service';
import {
  RefreshTokenMetadata,
  RefreshTokenService,
} from '../../application/auth/refresh-token.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import {
  AuthErrorCode,
  DEFAULT_STARTER_ACCOUNTS,
  SupportedCurrencyCode,
  UserProfile,
} from '@sistema-contable/shared';

const DUMMY_HASH = '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeg6Lruj3vjPGga31lW';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(PasswordResetTokenEntity)
    private readonly tokenRepository: Repository<PasswordResetTokenEntity>,
    @InjectDataSource()
    private readonly dataSource: DataSource,
    private readonly jwtService: JwtService,
    private readonly emailService: EmailService,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly refreshTokenService: RefreshTokenService,
  ) {}

  buildUserProfile(user: UserEntity): UserProfile {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      avatarUrl: user.avatarUrl ?? null,
      isOnboarded: Boolean(user.isOnboarded),
      hasPassword: Boolean(user.passwordHash),
      baseCurrencyId: user.baseCurrencyId ?? null,
      baseCurrency: user.baseCurrency
        ? {
            id: user.baseCurrency.id,
            code: user.baseCurrency.code as SupportedCurrencyCode,
            name: user.baseCurrency.name,
            symbol: user.baseCurrency.symbol,
            decimalPlaces: user.baseCurrency.decimalPlaces,
            isBase: true,
            rateToBase: 1,
          }
        : null,
      createdAt: user.createdAt?.toISOString(),
    };
  }

  async register(dto: RegisterDto, meta: RefreshTokenMetadata = {}) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.userRepository.findOne({ where: { email: normalizedEmail } });
    if (existing) {
      throw new ConflictException({
        code: AuthErrorCode.EMAIL_ALREADY_EXISTS,
        message: 'Email already registered',
      });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    const saved = await this.dataSource.transaction(async (manager) => {
      const user = manager.create(UserEntity, {
        fullName: dto.fullName.trim(),
        email: normalizedEmail,
        passwordHash,
        isOnboarded: false,
        baseCurrencyId: null,
        isActive: true,
      });

      const savedUser = await manager.save(UserEntity, user);

      const baseCurrency = await this.userCurrencyService.getUserBaseCurrency(
        savedUser.id,
        manager,
      );

      const currencyId = baseCurrency.id;

      const systemAccounts = DEFAULT_STARTER_ACCOUNTS.map((item) =>
        manager.create(AccountEntity, {
          userId: savedUser.id,
          name: item.name,
          type: item.type,
          currencyId,
          status: 'ACTIVE',
          isCashOrBank: !!item.isCashOrBank,
          systemRole: item.systemRole || null,
          isControlAccount: !!item.isControlAccount,
          controlType: item.controlType || null,
          metadata: null,
          parentId: null,
        }),
      );

      await manager.save(AccountEntity, systemAccounts);

      return savedUser;
    });

    const payload = { sub: saved.id, email: saved.email };
    const access_token = this.jwtService.sign(payload);
    const { rawToken: rawRefreshToken } = await this.refreshTokenService.issueRefreshToken(
      saved.id,
      meta,
    );

    return {
      access_token,
      user: this.buildUserProfile(saved),
      rawRefreshToken,
    };
  }

  async login(dto: LoginDto, meta: RefreshTokenMetadata = {}) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.userRepository.findOne({
      where: { email: normalizedEmail },
      relations: ['baseCurrency'],
    });

    if (!user || !user.passwordHash) {
      await bcrypt.compare(dto.password, DUMMY_HASH);
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Invalid email or password',
      });
    }

    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);

    if (!isMatch) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CREDENTIALS,
        message: 'Invalid email or password',
      });
    }

    if (!user.isActive) {
      throw new UnauthorizedException('Account is deactivated');
    }

    const payload = { sub: user.id, email: user.email };
    const access_token = this.jwtService.sign(payload);
    const { rawToken: rawRefreshToken } = await this.refreshTokenService.issueRefreshToken(
      user.id,
      meta,
    );

    return {
      access_token,
      user: this.buildUserProfile(user),
      rawRefreshToken,
    };
  }

  async refreshSession(rawToken: string | undefined, meta: RefreshTokenMetadata = {}) {
    if (!rawToken) {
      throw new UnauthorizedException({
        code: AuthErrorCode.REFRESH_TOKEN_INVALID,
        message: 'Invalid refresh token',
      });
    }

    const rotated = await this.refreshTokenService.rotateRefreshToken(rawToken, meta);
    const user = await this.userRepository.findOne({
      where: { id: rotated.userId },
      relations: ['baseCurrency'],
    });

    if (!user || !user.isActive) {
      throw new UnauthorizedException({
        code: AuthErrorCode.UNAUTHORIZED,
        message: 'Account is deactivated or not found',
      });
    }

    const payload = { sub: user.id, email: user.email };
    const access_token = this.jwtService.sign(payload);

    return {
      access_token,
      user: this.buildUserProfile(user),
      rawRefreshToken: rotated.rawToken,
    };
  }

  async logout(rawToken: string | undefined) {
    if (rawToken) {
      await this.refreshTokenService.revokeToken(rawToken);
    }
    return { success: true };
  }

  async logoutAll(userId: string) {
    await this.refreshTokenService.revokeAllForUser(userId);
    return { success: true };
  }

  async getProfile(user: UserEntity) {
    return this.buildUserProfile(user);
  }

  async changePassword(userId: string, dto: ChangePasswordDto) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (!user.passwordHash) {
      throw new BadRequestException('Account does not have a local password configured');
    }

    const isMatch = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!isMatch) {
      throw new UnauthorizedException({
        code: AuthErrorCode.INVALID_CURRENT_PASSWORD,
        message: 'Current password verification failed',
      });
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('New password cannot be identical to current password');
    }

    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(dto.newPassword, salt);
    await this.userRepository.save(user);
    await this.refreshTokenService.revokeAllForUser(user.id);

    return {
      message: 'Password updated successfully',
    };
  }

  async requestForgotPassword(dto: ForgotPasswordDto) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.userRepository.findOne({ where: { email: normalizedEmail } });

    if (user) {
      const rawToken = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 60 minutes

      const tokenRecord = this.tokenRepository.create({
        userId: user.id,
        tokenHash,
        expiresAt,
        used: false,
      });

      await this.tokenRepository.save(tokenRecord);

      const appUrl = process.env.APP_URL || 'http://localhost:3000';
      const resetUrl = `${appUrl}/reset-password?token=${rawToken}`;

      await this.emailService.sendPasswordResetEmail({
        to: user.email,
        fullName: user.fullName,
        resetUrl,
      });
    }

    return {
      message: 'If the email is registered, a password reset link has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordDto) {
    const tokenHash = crypto.createHash('sha256').update(dto.token).digest('hex');
    const tokenRecord = await this.tokenRepository.findOne({
      where: { tokenHash, used: false },
    });

    if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
      throw new BadRequestException({
        code: AuthErrorCode.EXPIRED_OR_INVALID_TOKEN,
        message: 'Invalid or expired password reset token',
      });
    }

    const user = await this.userRepository.findOne({ where: { id: tokenRecord.userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.newPassword, salt);

    await this.tokenRepository.manager.transaction(async (transactionalEntityManager) => {
      // Mark current token as used
      tokenRecord.used = true;
      await transactionalEntityManager.save(tokenRecord);

      // Update user password
      user.passwordHash = passwordHash;
      await transactionalEntityManager.save(user);

      // Invalidate any other active reset tokens for this user
      await transactionalEntityManager.update(
        PasswordResetTokenEntity,
        { userId: user.id, used: false },
        { used: true },
      );

      // Revoke all refresh tokens across all devices
      await this.refreshTokenService.revokeAllForUser(user.id, transactionalEntityManager);
    });

    return {
      message: 'Password reset successfully. You may now log in with your new password.',
    };
  }
}
