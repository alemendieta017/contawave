import { UnauthorizedException } from '@nestjs/common';
import { UserRepository } from '@/auth/domain/repositories/user.repository';
import { User } from '@/auth/domain/models/user.model';
import { JwtStrategy } from '@/auth/infrastructure/http/strategies/jwt.strategy';

describe('JwtStrategy', () => {
  let userRepositoryMock: jest.Mocked<UserRepository>;
  let strategy: JwtStrategy;

  const activeUser: User = {
    id: 'user-jwt-1',
    fullName: 'Ada Lovelace',
    email: 'ada@contawave.dev',
    passwordHash: 'hash',
    googleId: null,
    avatarUrl: null,
    isOnboarded: true,
    baseCurrencyId: 'cur-pyg',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  beforeEach(() => {
    userRepositoryMock = {
      findById: jest.fn(),
      findByEmail: jest.fn(),
      findByGoogleId: jest.fn(),
      createAndSave: jest.fn(),
      save: jest.fn(),
      provisionStarterAccounts: jest.fn(),
    };
    strategy = new JwtStrategy(userRepositoryMock);
  });

  it('returns active user loaded with baseCurrency relation', async () => {
    userRepositoryMock.findById.mockResolvedValue(activeUser);

    const result = await strategy.validate({ sub: 'user-jwt-1', email: 'ada@contawave.dev' });

    expect(userRepositoryMock.findById).toHaveBeenCalledWith('user-jwt-1', true);
    expect(result).toBe(activeUser);
  });

  it('throws UnauthorizedException when user is not found', async () => {
    userRepositoryMock.findById.mockResolvedValue(null);

    await expect(
      strategy.validate({ sub: 'missing-user', email: 'missing@contawave.dev' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('throws UnauthorizedException when user is inactive', async () => {
    userRepositoryMock.findById.mockResolvedValue({ ...activeUser, isActive: false });

    await expect(
      strategy.validate({ sub: 'user-jwt-1', email: 'ada@contawave.dev' }),
    ).rejects.toThrow(UnauthorizedException);
  });
});
