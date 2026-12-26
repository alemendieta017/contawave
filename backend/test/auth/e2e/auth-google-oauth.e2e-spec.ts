import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, UnauthorizedException, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as cookieParser from 'cookie-parser';
import { Repository } from 'typeorm';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  AuthErrorCode,
  DELETE_ACCOUNT_PHRASE,
  FACTORY_RESET_PHRASE,
} from '@sistema-contable/shared';
import { AppModule } from '@/app.module';
import {
  GoogleTokenPayload,
  GoogleTokenVerifierPort,
} from '@/auth/application/ports/google-token-verifier.port';
import { GoogleTokenVerifierService } from '@/auth/infrastructure/google-token-verifier.service';
import { UserEntity } from '@/auth/infrastructure/persistence/entities/user.entity';
import { AccountEntity } from '@/accounts/infrastructure/persistence/entities/account.entity';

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

describe('Auth Google OAuth & Passwordless Security (E2E)', () => {
  let app: INestApplication;
  let userRepo: Repository<UserEntity>;
  let accountRepo: Repository<AccountEntity>;

  const tokenPayloads = new Map<string, GoogleTokenPayload | Error>();

  const mockVerifier: Pick<GoogleTokenVerifierPort, 'verifyIdToken'> = {
    verifyIdToken: jest.fn(async (idToken: string) => {
      const entry = tokenPayloads.get(idToken);
      if (!entry) {
        throw new UnauthorizedException({
          code: AuthErrorCode.GOOGLE_TOKEN_INVALID,
          message: 'Invalid Google ID token',
        });
      }
      if (entry instanceof Error) {
        throw entry;
      }
      return entry;
    }),
  };

  const suffix = Date.now();
  const googleNewEmail = `google_new_${suffix}@example.com`;
  const googleNewId = `google-sub-new-${suffix}`;
  const linkedEmail = `linked_local_${suffix}@example.com`;
  const linkedPassword = 'LocalPassword123!';
  const linkedGoogleId = `google-sub-linked-${suffix}`;
  const dangerEmail = `google_danger_${suffix}@example.com`;
  const dangerGoogleId = `google-sub-danger-${suffix}`;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GoogleTokenVerifierService)
      .useValue(mockVerifier)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();

    userRepo = moduleFixture.get<Repository<UserEntity>>(getRepositoryToken(UserEntity));
    accountRepo = moduleFixture.get<Repository<AccountEntity>>(getRepositoryToken(AccountEntity));

    const nowSeconds = Math.floor(Date.now() / 1000);

    tokenPayloads.set('token-new-user', {
      googleId: googleNewId,
      email: googleNewEmail,
      emailVerified: true,
      fullName: 'Google New User',
      avatarUrl: 'https://lh3.googleusercontent.com/new-user.png',
      iat: nowSeconds,
    });

    tokenPayloads.set('token-link-user', {
      googleId: linkedGoogleId,
      email: linkedEmail,
      emailVerified: true,
      fullName: 'Linked User',
      avatarUrl: 'https://lh3.googleusercontent.com/linked-user.png',
      iat: nowSeconds,
    });

    tokenPayloads.set('token-danger-user', {
      googleId: dangerGoogleId,
      email: dangerEmail,
      emailVerified: true,
      fullName: 'Danger Google User',
      avatarUrl: 'https://lh3.googleusercontent.com/danger-user.png',
      iat: nowSeconds,
    });

    tokenPayloads.set(
      'token-unverified',
      new UnauthorizedException({
        code: AuthErrorCode.GOOGLE_EMAIL_NOT_VERIFIED,
        message: 'Google email is not verified',
      }),
    );
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('creates a new passwordless Google user, provisions starter accounts, and sets cw_refresh cookie', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'token-new-user' });

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('access_token');
    expect(res.body.user).toMatchObject({
      email: googleNewEmail,
      fullName: 'Google New User',
      avatarUrl: 'https://lh3.googleusercontent.com/new-user.png',
      hasPassword: false,
      isOnboarded: false,
    });

    const cookieLine = findSetCookie(res.headers['set-cookie'], 'cw_refresh');
    expect(cookieLine).toBeTruthy();
    expect(cookieLine).toContain('HttpOnly');

    const accounts = await accountRepo.find({ where: { userId: res.body.user.id } });
    expect(accounts.length).toBeGreaterThan(0);
    expect(accounts.some((a) => a.systemRole === 'CAPITAL')).toBe(true);
  });

  it('auto-links existing email/password user preserving passwordHash and isOnboarded', async () => {
    const registerRes = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Local User',
      email: linkedEmail,
      password: linkedPassword,
    });
    expect(registerRes.status).toBe(201);
    const localUserId = registerRes.body.user.id as string;

    await userRepo.update({ id: localUserId }, { isOnboarded: true });

    const googleRes = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'token-link-user' });

    expect(googleRes.status).toBe(200);
    expect(googleRes.body.user).toMatchObject({
      id: localUserId,
      email: linkedEmail,
      hasPassword: true,
      isOnboarded: true,
      avatarUrl: 'https://lh3.googleusercontent.com/linked-user.png',
    });

    // Existing local password login still works
    const loginRes = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: linkedEmail,
      password: linkedPassword,
    });
    expect(loginRes.status).toBe(200);
  });

  it('rejects unverified Google email with 401 GOOGLE_EMAIL_NOT_VERIFIED', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'token-unverified' });

    expect(res.status).toBe(401);
    expect(res.body.code).toBe(AuthErrorCode.GOOGLE_EMAIL_NOT_VERIFIED);
  });

  it('allows passwordless user to set a local password once and rejects replay with 400 PASSWORD_ALREADY_SET', async () => {
    const googleRes = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'token-new-user' });
    expect(googleRes.status).toBe(200);
    const accessToken = googleRes.body.access_token as string;

    const setRes = await request(app.getHttpServer())
      .post('/api/v1/auth/set-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ newPassword: 'NewLocalPassword123!' });

    expect(setRes.status).toBe(200);
    expect(setRes.body).toEqual({ message: 'Password set successfully' });

    const meRes = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.hasPassword).toBe(true);

    // Password login now works
    const loginRes = await request(app.getHttpServer()).post('/api/v1/auth/login').send({
      email: googleNewEmail,
      password: 'NewLocalPassword123!',
    });
    expect(loginRes.status).toBe(200);

    // Replay returns 400 PASSWORD_ALREADY_SET
    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/auth/set-password')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ newPassword: 'AnotherPassword456!' });
    expect(replayRes.status).toBe(400);
    expect(replayRes.body.code).toBe(AuthErrorCode.PASSWORD_ALREADY_SET);
  });

  it('supports Danger Zone FactoryReset and DeleteAccount with fresh googleIdToken for passwordless users', async () => {
    const googleRes = await request(app.getHttpServer())
      .post('/api/v1/auth/google')
      .send({ idToken: 'token-danger-user' });
    expect(googleRes.status).toBe(200);
    const accessToken = googleRes.body.access_token as string;
    const userId = googleRes.body.user.id as string;

    await userRepo.update({ id: userId }, { isOnboarded: true });

    const resetRes = await request(app.getHttpServer())
      .post('/api/v1/danger-zone/reset-data')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        confirmationPhrase: FACTORY_RESET_PHRASE,
        googleIdToken: 'token-danger-user',
      });

    expect(resetRes.status).toBe(201);
    expect(resetRes.body.success).toBe(true);

    const meAfterReset = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meAfterReset.status).toBe(200);
    expect(meAfterReset.body.isOnboarded).toBe(false);

    const deleteRes = await request(app.getHttpServer())
      .post('/api/v1/danger-zone/delete-account')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        confirmationPhrase: DELETE_ACCOUNT_PHRASE,
        googleIdToken: 'token-danger-user',
      });

    expect(deleteRes.status).toBe(201);
    expect(deleteRes.body.success).toBe(true);

    const meAfterDelete = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meAfterDelete.status).toBe(401);
  });
});
