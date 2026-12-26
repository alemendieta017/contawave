export interface GoogleTokenPayload {
  googleId: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  avatarUrl: string | null;
  iat?: number;
}

export const GOOGLE_TOKEN_VERIFIER_PORT = Symbol('GOOGLE_TOKEN_VERIFIER_PORT');

export abstract class GoogleTokenVerifierPort {
  abstract verifyIdToken(idToken: string): Promise<GoogleTokenPayload>;
}
