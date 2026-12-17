import { NotFoundException, UnauthorizedException } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { AuthErrorCode } from '@sistema-contable/shared';
import { InvalidCurrentPasswordException } from '../../domain/exceptions/auth.exception';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';
import { GoogleTokenVerifierPort } from '../auth/google-token-verifier.port';

export const GOOGLE_REAUTH_MAX_AGE_SECONDS = 300;

export interface DangerZoneReauthCredentials {
  currentPassword?: string;
  googleIdToken?: string;
}

export async function resolveAndVerifyDangerZoneUser(
  userOrId: UserEntity | string,
  userRepository: Repository<UserEntity>,
  dto: DangerZoneReauthCredentials,
  googleTokenVerifier: GoogleTokenVerifierPort,
): Promise<{ userId: string; user: UserEntity }> {
  const user =
    typeof userOrId === 'string'
      ? await userRepository.findOne({ where: { id: userOrId } })
      : userOrId;

  if (!user) {
    throw new NotFoundException('Usuario no encontrado');
  }

  await verifyDangerZoneIdentity(user, dto, googleTokenVerifier);
  return { userId: user.id, user };
}

export async function verifyDangerZoneIdentity(
  user: UserEntity,
  dto: DangerZoneReauthCredentials,
  googleTokenVerifier: GoogleTokenVerifierPort,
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
  if (
    verified.iat !== undefined &&
    Math.floor(Date.now() / 1000) - verified.iat > GOOGLE_REAUTH_MAX_AGE_SECONDS
  ) {
    throw new UnauthorizedException({
      code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
      message: 'La verificación de Google expiró. Vuelve a confirmar con Google.',
    });
  }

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
