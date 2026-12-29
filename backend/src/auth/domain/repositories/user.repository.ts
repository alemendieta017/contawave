import { User } from '../models/user.model';

export interface CreateUserData {
  fullName: string;
  email: string;
  passwordHash: string | null;
  googleId?: string | null;
  avatarUrl?: string | null;
  isOnboarded: boolean;
  baseCurrencyId: string | null;
  isActive: boolean;
}

export abstract class UserRepository {
  abstract findById(id: string, includeBaseCurrency?: boolean): Promise<User | null>;
  abstract findByEmail(email: string, includeBaseCurrency?: boolean): Promise<User | null>;
  abstract findByGoogleId(googleId: string, includeBaseCurrency?: boolean): Promise<User | null>;
  abstract createAndSave(data: CreateUserData): Promise<User>;
  abstract save(user: User): Promise<User>;
  abstract provisionStarterAccounts(userId: string, baseCurrencyId: string): Promise<void>;
}
