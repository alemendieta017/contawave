import type { CookieOptions, Response } from 'express';

export const REFRESH_COOKIE_NAME = 'cw_refresh';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
export const REFRESH_COOKIE_SAME_SITE = 'lax' as const;

function getRefreshTokenTtlMs(): number {
  const parsed = Number(process.env.REFRESH_TOKEN_TTL_DAYS || 30);
  const ttlDays = Number.isFinite(parsed) && parsed > 0 ? parsed : 30;
  return ttlDays * 86400_000;
}

function getBaseRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: REFRESH_COOKIE_SAME_SITE,
    secure: process.env.NODE_ENV === 'production',
    path: REFRESH_COOKIE_PATH,
  };
}

export function setRefreshCookie(res: Response, rawToken: string): void {
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    ...getBaseRefreshCookieOptions(),
    maxAge: getRefreshTokenTtlMs(),
  });
}

export function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, getBaseRefreshCookieOptions());
}
