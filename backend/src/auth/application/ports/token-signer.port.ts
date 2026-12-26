export interface AccessTokenPayload {
  sub: string;
  email: string;
}

export abstract class TokenSignerPort {
  abstract sign(payload: AccessTokenPayload): string;
}
