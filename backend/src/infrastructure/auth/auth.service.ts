import {
  Injectable,
  ConflictException,
  UnauthorizedException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource, EntityManager } from 'typeorm';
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
import { GoogleTokenVerifierPort } from '../../application/auth/google-token-verifier.port';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import {
  AccountStatus,
  AuthErrorCode,
  DEFAULT_STARTER_ACCOUNTS,
  PASSWORD_COMPLEXITY_MESSAGE,
  PASSWORD_REGEX,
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
    private readonly googleTokenVerifierService: GoogleTokenVerifierPort,
  ) {}

  private buildAuthResult(user: UserEntity, rawRefreshToken: string) {
    const payload = { sub: user.id, email: user.email };
    return {
      access_token: this.jwtService.sign(payload),
      user: this.buildUserProfile(user),
      rawRefreshToken,
    };
  }

  private async issueAuthResult(user: UserEntity, meta: RefreshTokenMetadata = {}) {
    const { rawToken } = await this.refreshTokenService.issueRefreshToken(user.id, meta);
    return this.buildAuthResult(user, rawToken);
  }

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

  private async provisionStarterAccounts(userId: string, manager: EntityManager): Promise<void> {
    const baseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId, manager);
    const currencyId = baseCurrency.id;

    const systemAccounts = DEFAULT_STARTER_ACCOUNTS.map((item) =>
      manager.create(AccountEntity, {
        userId,
        name: item.name,
        type: item.type,
        currencyId,
        status: AccountStatus.ACTIVE,
        isCashOrBank: !!item.isCashOrBank,
        systemRole: item.systemRole || null,
        isControlAccount: !!item.isControlAccount,
        controlType: item.controlType || null,
        metadata: null,
        parentId: null,
      }),
    );

    await manager.save(AccountEntity, systemAccounts);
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
      await this.provisionStarterAccounts(savedUser.id, manager);

      return savedUser;
    });

    return this.issueAuthResult(saved, meta);
  }

  async loginWithGoogle(idToken: string, meta: RefreshTokenMetadata = {}) {
    const verified = await this.googleTokenVerifierService.verifyIdToken(idToken);

    let user = await this.userRepository.findOne({
      where: { googleId: verified.googleId },
      relations: ['baseCurrency'],
    });

    if (!user) {
      user = await this.userRepository.findOne({
        where: { email: verified.email },
        relations: ['baseCurrency'],
      });
    }

    if (user) {
      if (!user.isActive) {
        throw new UnauthorizedException('Account is deactivated');
      }

      if (user.googleId && user.googleId !== verified.googleId) {
        throw new UnauthorizedException({
          code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
          message: 'Google identity does not match the linked account',
        });
      }

      let modified = false;
      if (!user.googleId) {
        user.googleId = verified.googleId;
        modified = true;
      }

      const nextAvatarUrl = verified.avatarUrl ?? user.avatarUrl;
      if (nextAvatarUrl !== user.avatarUrl) {
        user.avatarUrl = nextAvatarUrl;
        modified = true;
      }

      if (modified) {
        await this.userRepository.save(user);
      }

      return this.issueAuthResult(user, meta);
    }

    const createdUser = await this.dataSource.transaction(async (manager) => {
      const newUser = manager.create(UserEntity, {
        fullName: verified.fullName,
        email: verified.email,
        passwordHash: null,
        googleId: verified.googleId,
        avatarUrl: verified.avatarUrl,
        isOnboarded: false,
        baseCurrencyId: null,
        isActive: true,
      });

      const savedUser = await manager.save(UserEntity, newUser);
      await this.provisionStarterAccounts(savedUser.id, manager);

      return savedUser;
    });

    return this.issueAuthResult(createdUser, meta);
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

    return this.issueAuthResult(user, meta);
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

    return this.buildAuthResult(user, rotated.rawToken);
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
      throw new BadRequestException({
        code: AuthErrorCode.INVALID_CURRENT_PASSWORD,
        message: 'Account does not have a local password. Use set-password instead.',
      });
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
    const passwordHash = await bcrypt.hash(dto.newPassword, salt);

    await this.dataSource.transaction(async (manager) => {
      user.passwordHash = passwordHash;
      await manager.save(UserEntity, user);
      await this.refreshTokenService.revokeAllForUser(user.id, manager);
    });

    return {
      message: 'Password updated successfully',
    };
  }

  async setPassword(userId: string, newPassword: string) {
    const user = await this.userRepository.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    if (user.passwordHash) {
      throw new BadRequestException({
        code: AuthErrorCode.PASSWORD_ALREADY_SET,
        message: 'Password is already set for this account',
      });
    }

    if (!newPassword || !PASSWORD_REGEX.test(newPassword)) {
      throw new BadRequestException(PASSWORD_COMPLEXITY_MESSAGE);
    }

    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(newPassword, salt);
    await this.userRepository.save(user);

    return {
      message: 'Password set successfully',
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
