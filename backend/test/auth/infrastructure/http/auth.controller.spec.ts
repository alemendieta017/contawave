import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { Request, Response } from 'express';
import { AuthService } from '@/auth/application/services/auth.service';
import { User } from '@/auth/domain/models/user.model';
import { REFRESH_COOKIE_NAME } from '@/auth/infrastructure/http/helpers/auth-cookie.helper';
import { AuthController } from '@/auth/infrastructure/http/auth.controller';
import {
  DomainException,
  DomainUnauthorizedException,
  DomainValidationException,
} from '@/shared/domain/exceptions/domain.exception';

describe('AuthController', () => {
  let controller: AuthController;
  let authServiceMock: {
    register: jest.Mock;
    login: jest.Mock;
    loginWithGoogle: jest.Mock;
    refreshSession: jest.Mock;
    logout: jest.Mock;
    logoutAll: jest.Mock;
    getProfile: jest.Mock;
    changePassword: jest.Mock;
    setPassword: jest.Mock;
    requestForgotPassword: jest.Mock;
    resetPassword: jest.Mock;
  };

  const mockUser: User = {
    id: 'user-auth-1',
    fullName: 'Ada Lovelace',
    email: 'ada@contawave.dev',
    passwordHash: 'hashed',
    googleId: null,
    avatarUrl: null,
    isOnboarded: true,
    baseCurrencyId: 'cur-pyg',
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  const makeReq = (
    overrides: {
      userAgent?: string | string[];
      ip?: string;
      cookies?: Record<string, string>;
    } = {},
  ): Request =>
    ({
      headers: overrides.userAgent !== undefined ? { 'user-agent': overrides.userAgent } : {},
      ip: overrides.ip ?? '127.0.0.1',
      cookies: overrides.cookies ?? {},
    }) as unknown as Request;

  const makeRes = (): { res: Response; cookie: jest.Mock; clearCookie: jest.Mock } => {
    const cookie = jest.fn();
    const clearCookie = jest.fn();
    return {
      res: { cookie, clearCookie } as unknown as Response,
      cookie,
      clearCookie,
    };
  };

  beforeEach(async () => {
    authServiceMock = {
      register: jest.fn(),
      login: jest.fn(),
      loginWithGoogle: jest.fn(),
      refreshSession: jest.fn(),
      logout: jest.fn(),
      logoutAll: jest.fn(),
      getProfile: jest.fn(),
      changePassword: jest.fn(),
      setPassword: jest.fn(),
      requestForgotPassword: jest.fn(),
      resetPassword: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
      ],
    }).compile();

    controller = module.get<AuthController>(AuthController);
  });

  it('register sets refresh cookie and returns access_token and user', async () => {
    const { res, cookie } = makeRes();
    const dto = { fullName: 'Ada', email: 'ada@contawave.dev', password: 'Password123!' };
    authServiceMock.register.mockResolvedValue({
      access_token: 'jwt-1',
      user: { id: 'user-auth-1' },
      rawRefreshToken: 'raw-refresh-1',
    });

    const result = await controller.register(
      dto,
      makeReq({ userAgent: ['Chrome/120', 'Fallback'], ip: '10.0.0.1' }),
      res,
    );

    expect(authServiceMock.register).toHaveBeenCalledWith(dto, {
      userAgent: 'Chrome/120',
      ipAddress: '10.0.0.1',
    });
    expect(cookie).toHaveBeenCalledWith(REFRESH_COOKIE_NAME, 'raw-refresh-1', expect.any(Object));
    expect(result).toEqual({ access_token: 'jwt-1', user: { id: 'user-auth-1' } });
  });

  it('login sets refresh cookie and returns access_token and user', async () => {
    const { res, cookie } = makeRes();
    const dto = { email: 'ada@contawave.dev', password: 'Password123!' };
    authServiceMock.login.mockResolvedValue({
      access_token: 'jwt-2',
      user: { id: 'user-auth-1' },
      rawRefreshToken: 'raw-refresh-2',
    });

    const result = await controller.login(dto, makeReq({ userAgent: 'Safari' }), res);

    expect(authServiceMock.login).toHaveBeenCalledWith(dto, {
      userAgent: 'Safari',
      ipAddress: '127.0.0.1',
    });
    expect(cookie).toHaveBeenCalledWith(REFRESH_COOKIE_NAME, 'raw-refresh-2', expect.any(Object));
    expect(result).toEqual({ access_token: 'jwt-2', user: { id: 'user-auth-1' } });
  });

  it('googleLogin passes idToken, sets refresh cookie, and returns session payload', async () => {
    const { res, cookie } = makeRes();
    authServiceMock.loginWithGoogle.mockResolvedValue({
      access_token: 'jwt-g',
      user: { id: 'user-auth-1' },
      rawRefreshToken: 'raw-refresh-g',
    });

    const result = await controller.googleLogin({ idToken: 'google-id-token' }, makeReq(), res);

    expect(authServiceMock.loginWithGoogle).toHaveBeenCalledWith('google-id-token', {
      userAgent: undefined,
      ipAddress: '127.0.0.1',
    });
    expect(cookie).toHaveBeenCalledWith(REFRESH_COOKIE_NAME, 'raw-refresh-g', expect.any(Object));
    expect(result).toEqual({ access_token: 'jwt-g', user: { id: 'user-auth-1' } });
  });

  describe('refresh', () => {
    it('rotates refresh cookie and returns new access_token on success', async () => {
      const { res, cookie, clearCookie } = makeRes();
      authServiceMock.refreshSession.mockResolvedValue({
        access_token: 'jwt-next',
        user: { id: 'user-auth-1' },
        rawRefreshToken: 'raw-refresh-next',
      });

      const result = await controller.refresh(
        makeReq({ cookies: { [REFRESH_COOKIE_NAME]: 'old-raw' } }),
        res,
      );

      expect(authServiceMock.refreshSession).toHaveBeenCalledWith('old-raw', {
        userAgent: undefined,
        ipAddress: '127.0.0.1',
      });
      expect(cookie).toHaveBeenCalledWith(
        REFRESH_COOKIE_NAME,
        'raw-refresh-next',
        expect.any(Object),
      );
      expect(clearCookie).not.toHaveBeenCalled();
      expect(result).toEqual({ access_token: 'jwt-next', user: { id: 'user-auth-1' } });
    });

    it.each([
      ['UnauthorizedException', new UnauthorizedException('Expired')],
      ['DomainUnauthorizedException', new DomainUnauthorizedException('Revoked')],
      ['DomainException(UNAUTHORIZED)', new DomainException('UNAUTHORIZED', 'Reuse detected')],
    ])('clears refresh cookie and rethrows on %s', async (_label, err) => {
      const { res, clearCookie } = makeRes();
      authServiceMock.refreshSession.mockRejectedValue(err);

      await expect(controller.refresh(makeReq(), res)).rejects.toThrow(err);
      expect(clearCookie).toHaveBeenCalledWith(REFRESH_COOKIE_NAME, expect.any(Object));
    });

    it('does not clear refresh cookie on non-unauthorized errors', async () => {
      const { res, clearCookie } = makeRes();
      const err = new DomainValidationException('Temporary failure');
      authServiceMock.refreshSession.mockRejectedValue(err);

      await expect(controller.refresh(makeReq(), res)).rejects.toThrow(err);
      expect(clearCookie).not.toHaveBeenCalled();
    });
  });

  it('logout revokes token and clears refresh cookie', async () => {
    const { res, clearCookie } = makeRes();
    authServiceMock.logout.mockResolvedValue({ message: 'Sesión cerrada' });

    const result = await controller.logout(
      makeReq({ cookies: { [REFRESH_COOKIE_NAME]: 'raw-logout' } }),
      res,
    );

    expect(authServiceMock.logout).toHaveBeenCalledWith('raw-logout');
    expect(clearCookie).toHaveBeenCalledWith(REFRESH_COOKIE_NAME, expect.any(Object));
    expect(result).toEqual({ message: 'Sesión cerrada' });
  });

  it('logoutAll revokes all user sessions and clears refresh cookie', async () => {
    const { res, clearCookie } = makeRes();
    authServiceMock.logoutAll.mockResolvedValue({ message: 'Todas las sesiones cerradas' });

    const result = await controller.logoutAll(mockUser, res);

    expect(authServiceMock.logoutAll).toHaveBeenCalledWith('user-auth-1');
    expect(clearCookie).toHaveBeenCalledWith(REFRESH_COOKIE_NAME, expect.any(Object));
    expect(result).toEqual({ message: 'Todas las sesiones cerradas' });
  });

  it('me delegates to authService.getProfile', async () => {
    authServiceMock.getProfile.mockResolvedValue({ id: 'user-auth-1', email: 'ada@contawave.dev' });

    const result = await controller.me(mockUser);

    expect(authServiceMock.getProfile).toHaveBeenCalledWith(mockUser);
    expect(result).toEqual({ id: 'user-auth-1', email: 'ada@contawave.dev' });
  });

  it('changePassword updates refresh cookie and returns message only', async () => {
    const { res, cookie } = makeRes();
    const dto = { currentPassword: 'OldPassword1!', newPassword: 'NewPassword1!' };
    authServiceMock.changePassword.mockResolvedValue({
      message: 'Contraseña actualizada',
      rawRefreshToken: 'raw-refresh-cp',
    });

    const result = await controller.changePassword(mockUser, dto, makeReq(), res);

    expect(authServiceMock.changePassword).toHaveBeenCalledWith('user-auth-1', dto, {
      userAgent: undefined,
      ipAddress: '127.0.0.1',
    });
    expect(cookie).toHaveBeenCalledWith(REFRESH_COOKIE_NAME, 'raw-refresh-cp', expect.any(Object));
    expect(result).toEqual({ message: 'Contraseña actualizada' });
  });

  it('setPassword delegates user id and newPassword', async () => {
    authServiceMock.setPassword.mockResolvedValue({ message: 'Contraseña configurada' });

    const result = await controller.setPassword(mockUser, { newPassword: 'Password123!' });

    expect(authServiceMock.setPassword).toHaveBeenCalledWith('user-auth-1', 'Password123!');
    expect(result).toEqual({ message: 'Contraseña configurada' });
  });

  it('forgotPassword delegates payload to requestForgotPassword', async () => {
    const dto = { email: 'ada@contawave.dev' };
    authServiceMock.requestForgotPassword.mockResolvedValue({ message: 'Sent' });

    const result = await controller.forgotPassword(dto);

    expect(authServiceMock.requestForgotPassword).toHaveBeenCalledWith(dto);
    expect(result).toEqual({ message: 'Sent' });
  });

  it('resetPassword delegates payload to resetPassword', async () => {
    const dto = { token: 'reset-tok', newPassword: 'NewPassword123!' };
    authServiceMock.resetPassword.mockResolvedValue({ message: 'Reset done' });

    const result = await controller.resetPassword(dto);

    expect(authServiceMock.resetPassword).toHaveBeenCalledWith(dto);
    expect(result).toEqual({ message: 'Reset done' });
  });
});
