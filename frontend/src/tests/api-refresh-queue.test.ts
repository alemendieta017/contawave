import { api, getAccessToken, setAccessToken, setSessionCallbacks } from '../services/api';

describe('API client single-flight 401 refresh queue and memory token storage', () => {
  const originalFetch = global.fetch;

  beforeEach(() => {
    setAccessToken(null);
    setSessionCallbacks({});
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('stores access token strictly in memory and never writes to localStorage or sessionStorage', async () => {
    const setItemSpy = jest.spyOn(Storage.prototype, 'setItem');

    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: 'mem-token-123',
        user: {
          id: 'u-1',
          fullName: 'Test User',
          email: 'test@example.com',
          isOnboarded: false,
          hasPassword: true,
        },
      }),
    } as Response);

    await api.auth.login({ email: 'test@example.com', password: 'Password123!' });

    expect(getAccessToken()).toBe('mem-token-123');
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem('auth_token')).toBeNull();
    expect(localStorage.getItem('auth_user')).toBeNull();
    expect(sessionStorage).toHaveLength(0);
  });

  it('triggers exactly 1 POST /v1/auth/refresh for 3 concurrent 401 responses and retries all 3 transparently', async () => {
    setAccessToken('expired-access-token');

    const onRefreshed = jest.fn();
    const onExpired = jest.fn();
    setSessionCallbacks({ onRefreshed, onExpired });

    let refreshCallCount = 0;
    let resolveRefresh!: (value: Response) => void;
    const deferredRefresh = new Promise<Response>((resolve) => {
      resolveRefresh = resolve;
    });

    const fetchMock = jest.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/v1/auth/refresh')) {
        refreshCallCount += 1;
        expect(init?.credentials).toBe('include');
        return deferredRefresh;
      }

      const authHeader =
        init?.headers instanceof Headers
          ? init.headers.get('Authorization')
          : (init?.headers as Record<string, string> | undefined)?.['Authorization'];

      if (authHeader === 'Bearer expired-access-token') {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({ message: 'Unauthorized' }),
        } as Response);
      }

      if (authHeader === 'Bearer fresh-access-token') {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => ({ ok: true, url }),
        } as Response);
      }

      return Promise.resolve({
        ok: false,
        status: 500,
        json: async () => ({ message: 'Unexpected token' }),
      } as Response);
    });

    global.fetch = fetchMock as unknown as typeof fetch;

    const p1 = api.accounts.list();
    const p2 = api.periods.list();
    const p3 = api.currencies.list();

    // Wait a tick for all 3 initial calls to receive 401 and coalesce on the refresh promise
    await new Promise((r) => setTimeout(r, 10));
    expect(refreshCallCount).toBe(1);

    resolveRefresh({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: 'fresh-access-token',
        user: {
          id: 'u-1',
          fullName: 'Test User',
          email: 'test@example.com',
          isOnboarded: true,
          hasPassword: true,
        },
      }),
    } as Response);

    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    expect(refreshCallCount).toBe(1);
    expect(getAccessToken()).toBe('fresh-access-token');
    expect(onRefreshed).toHaveBeenCalledTimes(3);
    expect(onExpired).not.toHaveBeenCalled();
    expect(r1).toEqual(expect.objectContaining({ ok: true }));
    expect(r2).toEqual(expect.objectContaining({ ok: true }));
    expect(r3).toEqual(expect.objectContaining({ ok: true }));
  });

  it('clears memory token and calls onExpired when refresh fails', async () => {
    setAccessToken('expired-token');

    const onRefreshed = jest.fn();
    const onExpired = jest.fn();
    setSessionCallbacks({ onRefreshed, onExpired });

    global.fetch = jest.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/v1/auth/refresh')) {
        return Promise.resolve({
          ok: false,
          status: 401,
          json: async () => ({ code: 'AUTH_REFRESH_TOKEN_INVALID' }),
        } as Response);
      }
      return Promise.resolve({
        ok: false,
        status: 401,
        json: async () => ({ message: 'Unauthorized' }),
      } as Response);
    }) as unknown as typeof fetch;

    await expect(api.accounts.list()).rejects.toThrow('Unauthorized');

    expect(getAccessToken()).toBeNull();
    expect(onRefreshed).not.toHaveBeenCalled();
    expect(onExpired).toHaveBeenCalledTimes(1);
  });
});
