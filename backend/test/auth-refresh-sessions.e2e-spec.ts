import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as cookieParser from 'cookie-parser';
import * as crypto from 'crypto';
import { Repository } from 'typeorm';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuthErrorCode } from '@sistema-contable/shared';
import { AppModule } from '../src/app.module';
import { RefreshTokenEntity } from '../src/infrastructure/database/entities/refresh-token.entity';

function extractCookieValue(
  setCookieHeader: string[] | string | undefined,
  name: string,
): string | null {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const match = cookies.find((c) => c.startsWith(`${name}=`));
  if (!match) return null;
  return match.split(';')[0].slice(name.length + 1);
}

function findSetCookie(
  setCookieHeader: string[] | string | undefined,
  name: string,
): string | null {
  const cookies = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  return cookies.find((c) => c.startsWith(`${name}=`)) ?? null;
}

describe('Auth Refresh Sessions (E2E)', () => {
  let app: INestApplication;
  let refreshTokenRepo: Repository<RefreshTokenEntity>;

  const email = `refresh_e2e_${Date.now()}@example.com`;
  const password = 'Password123!';
  const newPassword = 'UpdatedPassword456!';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();

    refreshTokenRepo = moduleFixture.get<Repository<RefreshTokenEntity>>(
      getRepositoryToken(RefreshTokenEntity),
    );
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('sets cw_refresh HttpOnly cookie on register and does not leak rawRefreshToken in JSON', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Refresh Test User',
      email,
      password,
    });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('access_token');
    expect(res.body).not.toHaveProperty('rawRefreshToken');
    expect(res.body.user.isOnboarded).toBe(false);
    expect(res.body.user.hasPassword).toBe(true);

    const cookieLine = findSetCookie(res.headers['set-cookie'], 'cw_refresh');
    expect(cookieLine).toBeTruthy();
    expect(cookieLine).toContain('HttpOnly');
    expect(cookieLine).toContain('SameSite=Lax');
    expect(cookieLine).toContain('Path=/api/v1/auth');
  });

  it('rotates refresh token on POST /api/v1/auth/refresh and detects reuse revoking the entire family', async () => {
    const loginRes = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email,
      password,
    });
    expect(loginRes.status).toBe(200);
    const token1 = extractCookieValue(loginRes.headers['set-cookie'], 'cw_refresh');
    expect(token1).toBeTruthy();

    // Rotate token1 -> token2
    const refreshRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cw_refresh=${token1}`]);

    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body).toHaveProperty('access_token');
    expect(refreshRes.body.user.email).toBe(email);

    const token2 = extractCookieValue(refreshRes.headers['set-cookie'], 'cw_refresh');
    expect(token2).toBeTruthy();
    expect(token2).not.toBe(token1);

    // Verify token1 is revoked and linked to successor in DB
    const hash1 = crypto.createHash('sha256').update(token1!).digest('hex');
    const record1 = await refreshTokenRepo.findOne({ where: { tokenHash: hash1 } });
    expect(record1?.revokedAt).not.toBeNull();
    expect(record1?.replacedByTokenId).toBeTruthy();

    // Replay token1 -> triggers reuse detection & revokes entire family (including token2!)
    const reuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cw_refresh=${token1}`]);

    expect(reuseRes.status).toBe(401);
    expect(reuseRes.body.code).toBe(AuthErrorCode.REFRESH_TOKEN_REUSED);

    // Verify token2 in the same family was also revoked
    const token2AfterReuseRes = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cw_refresh=${token2}`]);

    expect(token2AfterReuseRes.status).toBe(401);
  });

  it('revokes current session on POST /api/v1/auth/logout', async () => {
    const loginRes = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email,
      password,
    });
    const token = extractCookieValue(loginRes.headers['set-cookie'], 'cw_refresh');
    expect(token).toBeTruthy();

    const logoutRes = await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('Cookie', [`cw_refresh=${token}`]);

    expect(logoutRes.status).toBe(200);
    expect(logoutRes.body).toEqual({ success: true });

    const refreshAfterLogout = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cw_refresh=${token}`]);
    expect(refreshAfterLogout.status).toBe(401);
  });

  it('revokes all sessions on POST /api/v1/auth/logout-all', async () => {
    const loginA = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email,
      password,
    });
    const loginB = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email,
      password,
    });

    const tokenA = extractCookieValue(loginA.headers['set-cookie'], 'cw_refresh');
    const tokenB = extractCookieValue(loginB.headers['set-cookie'], 'cw_refresh');
    const accessA = loginA.body.access_token;

    const logoutAllRes = await request(app.getHttpServer())
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${accessA}`)
      .set('Cookie', [`cw_refresh=${tokenA}`]);

    expect(logoutAllRes.status).toBe(200);
    expect(logoutAllRes.body).toEqual({ success: true });

    // Both tokenA and tokenB must now fail refresh
    const resA = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cw_refresh=${tokenA}`]);
    const resB = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cw_refresh=${tokenB}`]);

    expect(resA.status).toBe(401);
    expect(resB.status).toBe(401);
  });

  it('revokes all refresh tokens when user changes password', async () => {
    const loginRes = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email,
      password,
    });
    const refreshCookie = extractCookieValue(loginRes.headers['set-cookie'], 'cw_refresh');
    const accessToken = loginRes.body.access_token;

    const changeRes = await request(app.getHttpServer())
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        currentPassword: password,
        newPassword,
      });

    expect(changeRes.status).toBe(200);
    expect(changeRes.body).toEqual({ message: 'Password updated successfully' });
    const rotatedCookie = extractCookieValue(changeRes.headers['set-cookie'], 'cw_refresh');
    expect(rotatedCookie).toBeTruthy();
    expect(rotatedCookie).not.toBe(refreshCookie);

    const refreshAfterChange = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cw_refresh=${refreshCookie}`]);

    expect(refreshAfterChange.status).toBe(401);

    const refreshWithRotatedCookie = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('Cookie', [`cw_refresh=${rotatedCookie}`]);

    expect(refreshWithRotatedCookie.status).toBe(200);
  });
});
