import { PasswordResetToken } from '../models/user.model';

export interface CreatePasswordResetTokenData {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  used: boolean;
}

export abstract class PasswordResetTokenRepository {
  abstract createAndSave(data: CreatePasswordResetTokenData): Promise<PasswordResetToken>;
  abstract findActiveByTokenHash(tokenHash: string): Promise<PasswordResetToken | null>;
  abstract markUsed(id: string): Promise<void>;
  abstract invalidateAllActiveForUser(userId: string): Promise<void>;
}
