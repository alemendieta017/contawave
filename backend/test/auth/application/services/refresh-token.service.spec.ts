import { Test, TestingModule } from '@nestjs/testing';
import * as crypto from 'crypto';
import { AuthErrorCode } from '@sistema-contable/shared';
import { RefreshTokenService } from '@/auth/application/services/refresh-token.service';
import { RefreshTokenRepository } from '@/auth/domain/repositories/refresh-token.repository';
import { RefreshToken } from '@/auth/domain/models/user.model';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainUnauthorizedException } from '@/shared/domain/exceptions/domain.exception';

describe('RefreshTokenService', () => {
  let service: RefreshTokenService;
  let refreshTokenRepo: jest.Mocked<RefreshTokenRepository>;
  let txManager: { runInTransaction: jest.Mock };

  beforeEach(async () => {
    refreshTokenRepo = {
      createAndSave: jest.fn(async (dto) => ({
        ...dto,
        id: 'rt-1',
        createdAt: new Date(),
      })),
      findByTokenHashForUpdate: jest.fn(),
      save: jest.fn(async (token: RefreshToken) => token),
      revokeByFamily: jest.fn().mockResolvedValue(undefined),
      revokeByTokenHash: jest.fn().mockResolvedValue(undefined),
      revokeAllForUser: jest.fn().mockResolvedValue(undefined),
    };

    txManager = {
      runInTransaction: jest.fn(async (work: () => Promise<unknown>) => work()),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RefreshTokenService,
        { provide: RefreshTokenRepository, useValue: refreshTokenRepo },
        { provide: TransactionManager, useValue: txManager },
      ],
    }).compile();

    service = module.get<RefreshTokenService>(RefreshTokenService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('issueRefreshToken', () => {
    it('generates a random base64url token, stores SHA-256 hash and metadata', async () => {
      const { rawToken, entity } = await service.issueRefreshToken('user-1', {
        userAgent: 'JestAgent',
        ipAddress: '127.0.0.1',
      });

      expect(typeof rawToken).toBe('string');
      expect(rawToken.length).toBeGreaterThanOrEqual(60);

      const expectedHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      expect(entity.tokenHash).toBe(expectedHash);
      expect(entity.userId).toBe('user-1');
      expect(entity.familyId).toBeTruthy();
      expect(entity.revokedAt).toBeNull();
      expect(entity.userAgent).toBe('JestAgent');
      expect(entity.ipAddress).toBe('127.0.0.1');
      expect(entity.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86400_000);
    });
  });

  describe('rotateRefreshToken', () => {
    it('throws REFRESH_TOKEN_INVALID when token is not found', async () => {
      refreshTokenRepo.findByTokenHashForUpdate.mockResolvedValue(null);

      await expect(service.rotateRefreshToken('non-existent-token')).rejects.toMatchObject({
        kind: 'UNAUTHORIZED',
        code: AuthErrorCode.REFRESH_TOKEN_INVALID,
      });
    });

    it('detects reuse of a revoked token and revokes the entire family outside the inner transaction without rollback', async () => {
      const rawToken = 'reused-raw-token';
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const callOrder: string[] = [];

      txManager.runInTransaction.mockImplementationOnce(async (work: () => Promise<unknown>) => {
        const result = await work();
        callOrder.push('tx-committed');
        return result;
      });
      refreshTokenRepo.revokeByFamily.mockImplementationOnce(async () => {
        callOrder.push('revokeByFamily');
      });

      refreshTokenRepo.findByTokenHashForUpdate.mockResolvedValue({
        id: 'rt-old',
        userId: 'user-1',
        familyId: 'fam-123',
        tokenHash,
        revokedAt: new Date(Date.now() - 1000),
        replacedByTokenId: null,
        userAgent: null,
        ipAddress: null,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 100000),
      });

      await expect(service.rotateRefreshToken(rawToken)).rejects.toMatchObject({
        kind: 'UNAUTHORIZED',
        code: AuthErrorCode.REFRESH_TOKEN_REUSED,
      });

      expect(refreshTokenRepo.revokeByFamily).toHaveBeenCalledWith('fam-123', expect.any(Date));
      expect(callOrder).toEqual(['tx-committed', 'revokeByFamily']);
    });

    it('throws REFRESH_TOKEN_INVALID on expired token without setting revokedAt', async () => {
      const rawToken = 'expired-raw-token';
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiredRecord: RefreshToken = {
        id: 'rt-exp',
        userId: 'user-1',
        familyId: 'fam-1',
        tokenHash,
        revokedAt: null,
        replacedByTokenId: null,
        userAgent: null,
        ipAddress: null,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() - 5000),
      };
      refreshTokenRepo.findByTokenHashForUpdate.mockResolvedValue(expiredRecord);

      await expect(service.rotateRefreshToken(rawToken)).rejects.toThrow(
        DomainUnauthorizedException,
      );
      expect(refreshTokenRepo.save).not.toHaveBeenCalled();
      expect(refreshTokenRepo.revokeByFamily).not.toHaveBeenCalled();
    });

    it('rotates valid token in transaction with sliding expiration in the same family', async () => {
      const rawToken = 'valid-raw-token';
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const validRecord: RefreshToken = {
        id: 'rt-1',
        userId: 'user-1',
        familyId: 'fam-1',
        tokenHash,
        revokedAt: null,
        replacedByTokenId: null,
        userAgent: null,
        ipAddress: null,
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 500000),
      };
      refreshTokenRepo.findByTokenHashForUpdate.mockResolvedValue({ ...validRecord });
      refreshTokenRepo.createAndSave.mockImplementationOnce(async (dto) => ({
        ...dto,
        id: 'rt-successor',
        createdAt: new Date(),
      }));

      const result = await service.rotateRefreshToken(rawToken, {
        userAgent: 'Chrome',
        ipAddress: '10.0.0.1',
      });

      expect(result.userId).toBe('user-1');
      expect(result.rawToken).toBeTruthy();
      expect(result.rawToken).not.toBe(rawToken);
      expect(refreshTokenRepo.findByTokenHashForUpdate).toHaveBeenCalledWith(tokenHash);
      expect(refreshTokenRepo.createAndSave).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'user-1',
          familyId: 'fam-1',
          userAgent: 'Chrome',
          ipAddress: '10.0.0.1',
        }),
      );
      expect(refreshTokenRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'rt-1',
          replacedByTokenId: 'rt-successor',
          revokedAt: expect.any(Date),
        }),
      );
    });
  });

  describe('revokeToken & revokeAllForUser', () => {
    it('revokes a single token by hash', async () => {
      const rawToken = 'logout-token';
      const expectedHash = crypto.createHash('sha256').update(rawToken).digest('hex');

      await service.revokeToken(rawToken);

      expect(refreshTokenRepo.revokeByTokenHash).toHaveBeenCalledWith(
        expectedHash,
        expect.any(Date),
      );
    });

    it('revokes all active tokens for a user via repository', async () => {
      await service.revokeAllForUser('user-1');
      expect(refreshTokenRepo.revokeAllForUser).toHaveBeenCalledWith('user-1', expect.any(Date));
    });
  });
});
