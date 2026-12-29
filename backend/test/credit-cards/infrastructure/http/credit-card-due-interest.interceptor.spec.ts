import { CallHandler, ExecutionContext } from '@nestjs/common';
import { of } from 'rxjs';
import { CreditCardDueInterestService } from '@/credit-cards/application/services/credit-card-due-interest.service';
import { CreditCardDueInterestInterceptor } from '@/credit-cards/infrastructure/http/credit-card-due-interest.interceptor';

function createContext(
  type: 'http' | 'rpc',
  req?: { user?: { id?: string }; path?: string; url?: string; query?: Record<string, unknown> },
): ExecutionContext {
  return {
    getType: () => type,
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as ExecutionContext;
}

describe('CreditCardDueInterestInterceptor', () => {
  const next: CallHandler = {
    handle: jest.fn(() => of({ ok: true })),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    '/api/credit-cards',
    '/api/credit-cards/123',
    '/api/dashboard/summary',
    '/api/reports/cashflow',
    '/api/accounts',
    '/api/transactions',
    '/api/v1/accounts/summary',
    '/api/v1/transactions',
  ])('triggers ensureUpToDateForUser on financial path %s with timezoneOffset', async (path) => {
    const ensureUpToDateForUser = jest.fn().mockResolvedValue(0);
    const interceptor = new CreditCardDueInterestInterceptor({
      ensureUpToDateForUser,
    } as unknown as CreditCardDueInterestService);

    const ctx = createContext('http', {
      user: { id: 'user-1' },
      path,
      query: { timezoneOffset: '180' },
    });

    await interceptor.intercept(ctx, next);

    expect(ensureUpToDateForUser).toHaveBeenCalledWith('user-1', 180);
    expect(next.handle).toHaveBeenCalledTimes(1);
  });

  it('uses req.url when req.path is absent and handles missing or invalid timezoneOffset', async () => {
    const ensureUpToDateForUser = jest.fn().mockResolvedValue(0);
    const interceptor = new CreditCardDueInterestInterceptor({
      ensureUpToDateForUser,
    } as unknown as CreditCardDueInterestService);

    await interceptor.intercept(
      createContext('http', {
        user: { id: 'user-1' },
        url: '/api/credit-cards?timezoneOffset=abc',
        query: { timezoneOffset: 'abc' },
      }),
      next,
    );
    await interceptor.intercept(
      createContext('http', {
        user: { id: 'user-1' },
        url: '/api/dashboard',
        query: {},
      }),
      next,
    );

    expect(ensureUpToDateForUser).toHaveBeenNthCalledWith(1, 'user-1', undefined);
    expect(ensureUpToDateForUser).toHaveBeenNthCalledWith(2, 'user-1', undefined);
  });

  it.each([
    { desc: 'non-http context', type: 'rpc' as const, req: undefined },
    { desc: 'unauthenticated request', type: 'http' as const, req: { path: '/api/dashboard' } },
    {
      desc: 'non-financial path /api/auth/login',
      type: 'http' as const,
      req: { user: { id: 'user-1' }, path: '/api/auth/login' },
    },
    {
      desc: 'non-financial path /api/settings',
      type: 'http' as const,
      req: { user: { id: 'user-1' }, path: '/api/settings' },
    },
  ])('skips JIT check for $desc', async ({ type, req }) => {
    const ensureUpToDateForUser = jest.fn().mockResolvedValue(0);
    const interceptor = new CreditCardDueInterestInterceptor({
      ensureUpToDateForUser,
    } as unknown as CreditCardDueInterestService);

    await interceptor.intercept(createContext(type, req), next);

    expect(ensureUpToDateForUser).not.toHaveBeenCalled();
    expect(next.handle).toHaveBeenCalledTimes(1);
  });
});
