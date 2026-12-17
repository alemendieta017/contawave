import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UnauthorizedException } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import * as crypto from 'crypto';
import { AuthErrorCode } from '@sistema-contable/shared';
import { RefreshTokenService } from './refresh-token.service';
import { RefreshTokenEntity } from '../../infrastructure/database/entities/refresh-token.entity';

describe('RefreshTokenService', () => {
  let service: RefreshTokenService;
  let repo: any;
  let mockManager: any;
  let dataSource: any;

  beforeEach(async () => {
    repo = {
      create: jest.fn((dto) => ({ ...dto, id: 'rt-1' })),
      save: jest.fn((entity) => Promise.resolve(entity)),
      findOne: jest.fn(),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    mockManager = {
      findOne: jest.fn(),
      create: jest.fn((_cls, dto) => ({ ...dto, id: 'rt-successor' })),
      save: jest.fn((_cls, entity) => Promise.resolve(entity)),
    };

    dataSource = {
      transaction: jest.fn(async (cb) => cb(mockManager)),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RefreshTokenService,
        { provide: getRepositoryToken(RefreshTokenEntity), useValue: repo },
        { provide: DataSource, useValue: dataSource },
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
      repo.findOne.mockResolvedValue(null);

      await expect(service.rotateRefreshToken('non-existent-token')).rejects.toMatchObject({
        response: { code: AuthErrorCode.REFRESH_TOKEN_INVALID },
      });
    });

    it('detects reuse of a revoked token and revokes the entire family', async () => {
      const rawToken = 'reused-raw-token';
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      repo.findOne.mockResolvedValue({
        id: 'rt-old',
        userId: 'user-1',
        familyId: 'fam-123',
        tokenHash,
        revokedAt: new Date(Date.now() - 1000),
        expiresAt: new Date(Date.now() + 100000),
      });

      await expect(service.rotateRefreshToken(rawToken)).rejects.toMatchObject({
        response: { code: AuthErrorCode.REFRESH_TOKEN_REUSED },
      });

      expect(repo.update).toHaveBeenCalledWith(
        { familyId: 'fam-123', revokedAt: IsNull() },
        { revokedAt: expect.any(Date) },
      );
    });

    it('marks expired token as revoked and throws REFRESH_TOKEN_INVALID', async () => {
      const rawToken = 'expired-raw-token';
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiredRecord = {
        id: 'rt-exp',
        userId: 'user-1',
        familyId: 'fam-1',
        tokenHash,
        revokedAt: null,
        expiresAt: new Date(Date.now() - 5000),
      };
      repo.findOne.mockResolvedValue(expiredRecord);

      await expect(service.rotateRefreshToken(rawToken)).rejects.toThrow(UnauthorizedException);
      expect(repo.save).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'rt-exp', revokedAt: expect.any(Date) }),
      );
    });

    it('rotates valid token in transaction with sliding expiration in the same family', async () => {
      const rawToken = 'valid-raw-token';
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const validRecord = {
        id: 'rt-1',
        userId: 'user-1',
        familyId: 'fam-1',
        tokenHash,
        revokedAt: null,
        replacedByTokenId: null,
        expiresAt: new Date(Date.now() + 500000),
      };
      repo.findOne.mockResolvedValue(validRecord);
      mockManager.findOne.mockResolvedValue({ ...validRecord });

      const result = await service.rotateRefreshToken(rawToken, {
        userAgent: 'Chrome',
        ipAddress: '10.0.0.1',
      });

      expect(result.userId).toBe('user-1');
      expect(result.rawToken).toBeTruthy();
      expect(result.rawToken).not.toBe(rawToken);
      expect(mockManager.findOne).toHaveBeenCalledWith(RefreshTokenEntity, {
        where: { id: 'rt-1' },
        lock: { mode: 'pessimistic_write' },
      });
      expect(mockManager.create).toHaveBeenCalledWith(
        RefreshTokenEntity,
        expect.objectContaining({
          userId: 'user-1',
          familyId: 'fam-1',
          userAgent: 'Chrome',
          ipAddress: '10.0.0.1',
        }),
      );
      expect(mockManager.save).toHaveBeenCalledWith(
        RefreshTokenEntity,
        expect.objectContaining({
          id: 'rt-1',
          replacedByTokenId: 'rt-successor',
          revokedAt: expect.any(Date),
        }),
      );
    });

    it('detects concurrent reuse after pessimistic lock and revokes family outside rollback', async () => {
      const rawToken = 'race-raw-token';
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const record = {
        id: 'rt-race',
        userId: 'user-1',
        familyId: 'fam-race',
        tokenHash,
        revokedAt: null,
        expiresAt: new Date(Date.now() + 500000),
      };
      repo.findOne.mockResolvedValue(record);
      mockManager.findOne.mockResolvedValue({
        ...record,
        revokedAt: new Date(),
      });

      await expect(service.rotateRefreshToken(rawToken)).rejects.toMatchObject({
        response: { code: AuthErrorCode.REFRESH_TOKEN_REUSED },
      });

      expect(repo.update).toHaveBeenCalledWith(
        { familyId: 'fam-race', revokedAt: IsNull() },
        { revokedAt: expect.any(Date) },
      );
    });
  });

  describe('revokeToken & revokeAllForUser', () => {
    it('revokes a single token by hash', async () => {
      const rawToken = 'logout-token';
      const expectedHash = crypto.createHash('sha256').update(rawToken).digest('hex');

      await service.revokeToken(rawToken);

      expect(repo.update).toHaveBeenCalledWith(
        { tokenHash: expectedHash, revokedAt: IsNull() },
        { revokedAt: expect.any(Date) },
      );
    });

    it('revokes all active tokens for a user via repo or EntityManager', async () => {
      await service.revokeAllForUser('user-1');
      expect(repo.update).toHaveBeenCalledWith(
        { userId: 'user-1', revokedAt: IsNull() },
        { revokedAt: expect.any(Date) },
      );

      const em = { update: jest.fn().mockResolvedValue({ affected: 2 }) } as any;
      await service.revokeAllForUser('user-2', em);
      expect(em.update).toHaveBeenCalledWith(
        RefreshTokenEntity,
        { userId: 'user-2', revokedAt: IsNull() },
        { revokedAt: expect.any(Date) },
      );
    });
  });

  describe('cookie helpers', () => {
    it('returns cw_refresh cookie name and HttpOnly SameSite=Lax options', () => {
      expect(service.getCookieName()).toBe('cw_refresh');
      expect(service.getCookieOptions()).toMatchObject({
        httpOnly: true,
        sameSite: 'lax',
        path: '/api/v1/auth',
      });
      expect(service.getClearCookieOptions()).toMatchObject({
        httpOnly: true,
        sameSite: 'lax',
        path: '/api/v1/auth',
      });
    });
  });
});
