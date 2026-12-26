import { Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import {
  AuthErrorCode,
  PASSWORD_COMPLEXITY_MESSAGE,
  PASSWORD_REGEX,
  UserProfile,
} from '@sistema-contable/shared';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { EmailPort } from '../../shared/application/ports/email.port';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainConflictException,
  DomainUnauthorizedException,
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { InvalidCurrentPasswordException } from '../domain/exceptions/auth.exception';
import { PasswordResetTokenRepository } from '../domain/repositories/password-reset-token.repository';
import { UserRepository } from '../domain/repositories/user.repository';
import { User } from '../domain/user.model';
import { GoogleTokenVerifierPort } from './ports/google-token-verifier.port';
import { TokenSignerPort } from './ports/token-signer.port';
import { RefreshTokenMetadata, RefreshTokenService } from './refresh-token.service';
import { UserProfileMapper } from './user-profile.mapper';

const DUMMY_HASH = '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeg6Lruj3vjPGga31lW';

export interface RegisterInput {
  fullName: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

export interface ForgotPasswordInput {
  email: string;
}

export interface ResetPasswordInput {
  token: string;
  newPassword: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly tokenRepository: PasswordResetTokenRepository,
    private readonly txManager: TransactionManager,
    private readonly tokenSigner: TokenSignerPort,
    private readonly emailPort: EmailPort,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly refreshTokenService: RefreshTokenService,
    private readonly googleTokenVerifierService: GoogleTokenVerifierPort,
    private readonly userProfileMapper: UserProfileMapper,
  ) {}

  private buildAuthResult(user: User, rawRefreshToken: string) {
    const payload = { sub: user.id, email: user.email };
    return {
      access_token: this.tokenSigner.sign(payload),
      user: this.buildUserProfile(user),
      rawRefreshToken,
    };
  }

  private async issueAuthResult(user: User, meta: RefreshTokenMetadata = {}) {
    const { rawToken } = await this.refreshTokenService.issueRefreshToken(user.id, meta);
    return this.buildAuthResult(user, rawToken);
  }

  buildUserProfile(user: User): UserProfile {
    return this.userProfileMapper.toProfile(user);
  }

  async register(dto: RegisterInput, meta: RefreshTokenMetadata = {}) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const existing = await this.userRepository.findByEmail(normalizedEmail);
    if (existing) {
      throw new DomainConflictException(
        'Email already registered',
        AuthErrorCode.EMAIL_ALREADY_EXISTS,
      );
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.password, salt);

    const saved = await this.txManager.runInTransaction(async () => {
      const savedUser = await this.userRepository.createAndSave({
        fullName: dto.fullName.trim(),
        email: normalizedEmail,
        passwordHash,
        isOnboarded: false,
        baseCurrencyId: null,
        isActive: true,
      });

      const baseCurrency = await this.userCurrencyService.getUserBaseCurrency(savedUser.id);
      await this.userRepository.provisionStarterAccounts(savedUser.id, baseCurrency.id);

      return savedUser;
    });

    return this.issueAuthResult(saved, meta);
  }

  async loginWithGoogle(idToken: string, meta: RefreshTokenMetadata = {}) {
    const verified = await this.googleTokenVerifierService.verifyIdToken(idToken);

    let user = await this.userRepository.findByGoogleId(verified.googleId, true);

    if (!user) {
      user = await this.userRepository.findByEmail(verified.email, true);
    }

    if (user) {
      if (!user.isActive) {
        throw new DomainUnauthorizedException('Account is deactivated');
      }

      if (user.googleId && user.googleId !== verified.googleId) {
        throw new DomainUnauthorizedException(
          'Google identity does not match the linked account',
          AuthErrorCode.GOOGLE_TOKEN_INVALID,
        );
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

    const createdUser = await this.txManager.runInTransaction(async () => {
      const savedUser = await this.userRepository.createAndSave({
        fullName: verified.fullName,
        email: verified.email,
        passwordHash: null,
        googleId: verified.googleId,
        avatarUrl: verified.avatarUrl,
        isOnboarded: false,
        baseCurrencyId: null,
        isActive: true,
      });

      const baseCurrency = await this.userCurrencyService.getUserBaseCurrency(savedUser.id);
      await this.userRepository.provisionStarterAccounts(savedUser.id, baseCurrency.id);

      return savedUser;
    });

    return this.issueAuthResult(createdUser, meta);
  }

  async login(dto: LoginInput, meta: RefreshTokenMetadata = {}) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.userRepository.findByEmail(normalizedEmail, true);

    if (!user || !user.passwordHash) {
      await bcrypt.compare(dto.password, DUMMY_HASH);
      throw new DomainUnauthorizedException(
        'Invalid email or password',
        AuthErrorCode.INVALID_CREDENTIALS,
      );
    }

    const isMatch = await bcrypt.compare(dto.password, user.passwordHash);

    if (!isMatch) {
      throw new DomainUnauthorizedException(
        'Invalid email or password',
        AuthErrorCode.INVALID_CREDENTIALS,
      );
    }

    if (!user.isActive) {
      throw new DomainUnauthorizedException('Account is deactivated');
    }

    return this.issueAuthResult(user, meta);
  }

  async refreshSession(rawToken: string | undefined, meta: RefreshTokenMetadata = {}) {
    if (!rawToken) {
      throw new DomainUnauthorizedException(
        'Invalid refresh token',
        AuthErrorCode.REFRESH_TOKEN_INVALID,
      );
    }

    const rotated = await this.refreshTokenService.rotateRefreshToken(rawToken, meta);
    const user = await this.userRepository.findById(rotated.userId, true);

    if (!user || !user.isActive) {
      throw new DomainUnauthorizedException(
        'Account is deactivated or not found',
        AuthErrorCode.UNAUTHORIZED,
      );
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

  async getProfile(user: User) {
    return this.buildUserProfile(user);
  }

  async changePassword(userId: string, dto: ChangePasswordInput, meta: RefreshTokenMetadata = {}) {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new EntityNotFoundException('User not found');
    }

    if (!user.passwordHash) {
      throw new DomainValidationException(
        'Account does not have a local password. Use set-password instead.',
        AuthErrorCode.INVALID_CURRENT_PASSWORD,
      );
    }

    const isMatch = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!isMatch) {
      throw new InvalidCurrentPasswordException('Current password verification failed');
    }

    if (dto.currentPassword === dto.newPassword) {
      throw new DomainValidationException('New password cannot be identical to current password');
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.newPassword, salt);

    const { rawToken } = await this.txManager.runInTransaction(async () => {
      user.passwordHash = passwordHash;
      await this.userRepository.save(user);
      await this.refreshTokenService.revokeAllForUser(user.id);
      return this.refreshTokenService.issueRefreshToken(user.id, meta);
    });

    return {
      message: 'Password updated successfully',
      rawRefreshToken: rawToken,
    };
  }

  async setPassword(userId: string, newPassword: string) {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new EntityNotFoundException('User not found');
    }

    if (user.passwordHash) {
      throw new DomainValidationException(
        'Password is already set for this account',
        AuthErrorCode.PASSWORD_ALREADY_SET,
      );
    }

    if (!newPassword || !PASSWORD_REGEX.test(newPassword)) {
      throw new DomainValidationException(PASSWORD_COMPLEXITY_MESSAGE);
    }

    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(newPassword, salt);
    await this.userRepository.save(user);

    return {
      message: 'Password set successfully',
    };
  }

  async requestForgotPassword(dto: ForgotPasswordInput) {
    const normalizedEmail = dto.email.trim().toLowerCase();
    const user = await this.userRepository.findByEmail(normalizedEmail);

    if (user) {
      const rawToken = crypto.randomUUID();
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 60 minutes

      await this.tokenRepository.createAndSave({
        userId: user.id,
        tokenHash,
        expiresAt,
        used: false,
      });

      const appUrl = process.env.APP_URL || 'http://localhost:3000';
      const resetUrl = `${appUrl}/reset-password?token=${rawToken}`;

      await this.emailPort.sendPasswordResetEmail({
        to: user.email,
        fullName: user.fullName,
        resetUrl,
      });
    }

    return {
      message: 'If the email is registered, a password reset link has been sent.',
    };
  }

  async resetPassword(dto: ResetPasswordInput) {
    const tokenHash = crypto.createHash('sha256').update(dto.token).digest('hex');
    const tokenRecord = await this.tokenRepository.findActiveByTokenHash(tokenHash);

    if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
      throw new DomainValidationException(
        'Invalid or expired password reset token',
        AuthErrorCode.EXPIRED_OR_INVALID_TOKEN,
      );
    }

    const user = await this.userRepository.findById(tokenRecord.userId);
    if (!user) {
      throw new EntityNotFoundException('User not found');
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(dto.newPassword, salt);

    await this.txManager.runInTransaction(async () => {
      await this.tokenRepository.markUsed(tokenRecord.id);

      user.passwordHash = passwordHash;
      await this.userRepository.save(user);

      await this.tokenRepository.invalidateAllActiveForUser(user.id);
      await this.refreshTokenService.revokeAllForUser(user.id);
    });

    return {
      message: 'Password reset successfully. You may now log in with your new password.',
    };
  }
}
