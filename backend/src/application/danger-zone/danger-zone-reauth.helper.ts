import { UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { AuthErrorCode } from '@sistema-contable/shared';
import { InvalidCurrentPasswordException } from '../../domain/exceptions/auth.exception';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';
import { GoogleTokenVerifierService } from '../auth/google-token-verifier.service';

export interface DangerZoneReauthCredentials {
  currentPassword?: string;
  googleIdToken?: string;
}

export async function verifyDangerZoneIdentity(
  user: UserEntity,
  dto: DangerZoneReauthCredentials,
  googleTokenVerifier: GoogleTokenVerifierService,
): Promise<void> {
  if (user.passwordHash) {
    if (!dto.currentPassword) {
      throw new InvalidCurrentPasswordException();
    }
    const isMatch = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!isMatch) {
      throw new InvalidCurrentPasswordException();
    }
    return;
  }

  if (!dto.googleIdToken?.trim()) {
    throw new UnauthorizedException({
      code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
      message: 'Se requiere reautenticación válida con Google',
    });
  }

  const verified = await googleTokenVerifier.verifyIdToken(dto.googleIdToken);
  const identityMatches = user.googleId
    ? verified.googleId === user.googleId
    : Boolean(user.email && verified.email === user.email.trim().toLowerCase());

  if (!identityMatches) {
    throw new UnauthorizedException({
      code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
      message: 'Se requiere reautenticación válida con Google',
    });
  }
}
