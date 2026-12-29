import { Injectable, UnauthorizedException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { AuthErrorCode } from '@sistema-contable/shared';
import {
  GoogleTokenPayload,
  GoogleTokenVerifierPort,
} from '../../application/ports/google-token-verifier.port';

@Injectable()
export class GoogleTokenVerifierAdapter extends GoogleTokenVerifierPort {
  private readonly client = new OAuth2Client();

  async verifyIdToken(idToken: string): Promise<GoogleTokenPayload> {
    const audience = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!audience || !idToken?.trim()) {
      throw new UnauthorizedException({
        code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
        message: 'Google token verification failed',
      });
    }

    let payload;
    try {
      const ticket = await this.client.verifyIdToken({
        idToken,
        audience,
      });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException({
        code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
        message: 'Invalid Google ID token',
      });
    }

    if (!payload?.sub) {
      throw new UnauthorizedException({
        code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
        message: 'Invalid Google ID token',
      });
    }

    if (!payload.email || payload.email_verified !== true) {
      throw new UnauthorizedException({
        code: AuthErrorCode.GOOGLE_EMAIL_NOT_VERIFIED,
        message: 'Google email is not verified',
      });
    }

    const normalizedEmail = payload.email.trim().toLowerCase();
    return {
      googleId: payload.sub,
      email: normalizedEmail,
      emailVerified: true,
      fullName: payload.name?.trim() || normalizedEmail.split('@')[0],
      avatarUrl: payload.picture || null,
      iat: payload.iat,
    };
  }
}
