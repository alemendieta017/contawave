import type { Response } from 'express';
import {
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
  REFRESH_COOKIE_SAME_SITE,
  setRefreshCookie,
  clearRefreshCookie,
} from '@/auth/infrastructure/http/helpers/auth-cookie.helper';

describe('auth-cookie.helper', () => {
  it('sets cw_refresh cookie with HttpOnly, SameSite=Lax, and /api/v1/auth path', () => {
    const res = {
      cookie: jest.fn(),
      clearCookie: jest.fn(),
    } as unknown as Response;

    setRefreshCookie(res, 'raw-token-123');

    expect(res.cookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      'raw-token-123',
      expect.objectContaining({
        httpOnly: true,
        sameSite: REFRESH_COOKIE_SAME_SITE,
        path: REFRESH_COOKIE_PATH,
        maxAge: expect.any(Number),
      }),
    );
  });

  it('clears cw_refresh cookie with matching base cookie options', () => {
    const res = {
      cookie: jest.fn(),
      clearCookie: jest.fn(),
    } as unknown as Response;

    clearRefreshCookie(res);

    expect(res.clearCookie).toHaveBeenCalledWith(
      REFRESH_COOKIE_NAME,
      expect.objectContaining({
        httpOnly: true,
        sameSite: REFRESH_COOKIE_SAME_SITE,
        path: REFRESH_COOKIE_PATH,
      }),
    );
  });
});
