import { RefreshToken } from '../models/user.model';

export interface CreateRefreshTokenData {
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
  userAgent: string | null;
  ipAddress: string | null;
}

export abstract class RefreshTokenRepository {
  abstract createAndSave(data: CreateRefreshTokenData): Promise<RefreshToken>;
  abstract findByTokenHashForUpdate(tokenHash: string): Promise<RefreshToken | null>;
  abstract save(token: RefreshToken): Promise<RefreshToken>;
  abstract revokeByFamily(familyId: string, revokedAt: Date): Promise<void>;
  abstract revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void>;
  abstract revokeAllForUser(userId: string, revokedAt: Date): Promise<void>;
}
