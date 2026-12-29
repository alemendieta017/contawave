import bcrypt from 'bcrypt';
import { AuthErrorCode } from '@sistema-contable/shared';
import { GoogleTokenVerifierPort } from '../../../auth/application/ports/google-token-verifier.port';
import { InvalidCurrentPasswordException } from '../../../auth/domain/exceptions/auth.exception';
import { UserRepository } from '../../../auth/domain/repositories/user.repository';
import { User } from '../../../auth/domain/models/user.model';
import {
  DomainUnauthorizedException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';

export const GOOGLE_REAUTH_MAX_AGE_SECONDS = 300;

export interface DangerZoneReauthCredentials {
  currentPassword?: string;
  googleIdToken?: string;
}

export async function resolveAndVerifyDangerZoneUser(
  userOrId: User | string,
  userRepository: UserRepository,
  dto: DangerZoneReauthCredentials,
  googleTokenVerifier: GoogleTokenVerifierPort,
): Promise<{ userId: string; user: User }> {
  const user = typeof userOrId === 'string' ? await userRepository.findById(userOrId) : userOrId;

  if (!user) {
    throw new EntityNotFoundException('Usuario no encontrado');
  }

  await verifyDangerZoneIdentity(user, dto, googleTokenVerifier);
  return { userId: user.id, user };
}

export async function verifyDangerZoneIdentity(
  user: User,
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
    throw new DomainUnauthorizedException(
      'Se requiere reautenticación válida con Google',
      AuthErrorCode.GOOGLE_TOKEN_INVALID,
    );
  }

  const verified = await googleTokenVerifier.verifyIdToken(dto.googleIdToken);
  if (
    verified.iat !== undefined &&
    Math.floor(Date.now() / 1000) - verified.iat > GOOGLE_REAUTH_MAX_AGE_SECONDS
  ) {
    throw new DomainUnauthorizedException(
      'La verificación de Google expiró. Vuelve a confirmar con Google.',
      AuthErrorCode.GOOGLE_TOKEN_INVALID,
    );
  }

  const identityMatches = user.googleId
    ? verified.googleId === user.googleId
    : Boolean(user.email && verified.email === user.email.trim().toLowerCase());

  if (!identityMatches) {
    throw new DomainUnauthorizedException(
      'Se requiere reautenticación válida con Google',
      AuthErrorCode.GOOGLE_TOKEN_INVALID,
    );
  }
}
