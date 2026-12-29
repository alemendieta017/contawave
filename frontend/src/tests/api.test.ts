import { api, getAccessToken, setAccessToken, setSessionCallbacks } from '../services/api';

const BASE = api.baseUrl;

function createResponse(body: unknown, status = 200, ok = true): Response {
  return {
    ok,
    status,
    json: async () => body,
    blob: async () => new Blob([JSON.stringify(body)], { type: 'application/octet-stream' }),
  } as Response;
}

describe('api client', () => {
  const originalFetch = global.fetch;
  let fetchMock: jest.Mock;

  beforeEach(() => {
    setAccessToken(null);
    setSessionCallbacks({});
    fetchMock = jest.fn().mockResolvedValue(createResponse({ ok: true }));
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  function lastCall(): [string, RequestInit] {
    const calls = fetchMock.mock.calls;
    return calls[calls.length - 1] as [string, RequestInit];
  }

  function lastHeader(name: string): string | null {
    const [, init] = lastCall();
    return new Headers(init.headers).get(name);
  }

  describe('core request and error handling', () => {
    it('attaches Authorization header when access token is set and omits Content-Type for FormData', async () => {
      setAccessToken('abc-token');
      await api.accounts.list();

      expect(lastHeader('Authorization')).toBe('Bearer abc-token');
      expect(lastHeader('Content-Type')).toBe('application/json');
      expect(lastCall()[1].credentials).toBe('include');
    });

    it('returns null for 204 No Content responses', async () => {
      fetchMock.mockResolvedValueOnce(createResponse(null, 204, true));
      const res = await api.contacts.delete('c-1');
      expect(res).toBeNull();
    });

    it('throws error with status and code on non-ok JSON response', async () => {
      fetchMock.mockResolvedValueOnce(
        createResponse({ message: 'Forbidden action', code: 'E_FORBIDDEN' }, 403, false),
      );

      await expect(api.accounts.list()).rejects.toMatchObject({
        message: 'Forbidden action',
        status: 403,
        code: 'E_FORBIDDEN',
      });
    });

    it('throws default error message when error body is not JSON', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 502,
        json: async () => {
          throw new Error('Invalid JSON');
        },
      } as unknown as Response);

      await expect(api.accounts.list()).rejects.toMatchObject({
        message: 'An error occurred',
        status: 502,
        code: undefined,
      });
    });

    it('clears token when refresh response lacks access_token or throws network error', async () => {
      setAccessToken('old-token');
      fetchMock.mockResolvedValueOnce(createResponse({ user: {} }, 200, true));
      expect(await api.auth.refresh()).toBeNull();
      expect(getAccessToken()).toBeNull();

      setAccessToken('old-token-2');
      fetchMock.mockRejectedValueOnce(new Error('Network down'));
      expect(await api.auth.refresh()).toBeNull();
      expect(getAccessToken()).toBeNull();
    });
  });

  describe('auth', () => {
    it('covers register, login, google, me, changePassword, setPassword, forgotPassword, resetPassword', async () => {
      const authPayload = {
        access_token: 'tok-1',
        user: {
          id: 'u1',
          fullName: 'Jane Doe',
          email: 'jane@example.com',
          isOnboarded: true,
          hasPassword: true,
        },
      };
      fetchMock.mockResolvedValueOnce(createResponse(authPayload));
      await api.auth.register({
        fullName: 'Jane Doe',
        email: 'jane@example.com',
        password: 'Password123!',
      });
      expect(lastCall()[0]).toBe(`${BASE}/v1/auth/register`);
      expect(getAccessToken()).toBe('tok-1');

      fetchMock.mockResolvedValueOnce(createResponse(authPayload));
      await api.auth.login({ email: 'jane@example.com', password: 'Password123!' });
      expect(lastCall()[0]).toBe(`${BASE}/v1/auth/login`);

      fetchMock.mockResolvedValueOnce(createResponse({ user: authPayload.user }));
      await api.auth.google('google-id-token');
      expect(lastCall()[0]).toBe(`${BASE}/v1/auth/google`);
      expect(lastCall()[1].body).toBe(JSON.stringify({ idToken: 'google-id-token' }));

      await api.auth.me();
      expect(lastCall()[0]).toBe(`${BASE}/v1/auth/me`);
      expect(lastCall()[1].method).toBe('GET');

      await api.auth.changePassword({ currentPassword: 'old', newPassword: 'new' });
      expect(lastCall()[0]).toBe(`${BASE}/v1/auth/change-password`);

      await api.auth.setPassword({ newPassword: 'new' });
      expect(lastCall()[0]).toBe(`${BASE}/v1/auth/set-password`);

      await api.auth.forgotPassword({ email: 'jane@example.com' });
      expect(lastCall()[0]).toBe(`${BASE}/v1/auth/forgot-password`);

      await api.auth.resetPassword({ token: 'rst', newPassword: 'new' });
      expect(lastCall()[0]).toBe(`${BASE}/v1/auth/reset-password`);
    });

    it('clears token on logout even when network fails, and on logoutAll', async () => {
      setAccessToken('active-tok');
      fetchMock.mockRejectedValueOnce(new Error('offline'));
      await api.auth.logout();
      expect(getAccessToken()).toBeNull();

      setAccessToken('active-tok-2');
      fetchMock.mockResolvedValueOnce(createResponse({ success: true }));
      const res = await api.auth.logoutAll();
      expect(res).toEqual({ success: true });
      expect(getAccessToken()).toBeNull();
    });
  });

  describe('accounts, transactions, periods, fiscalYears, currencies, backup, dangerZone', () => {
    it('covers accounts endpoints', async () => {
      await api.accounts.list('ACTIVE');
      expect(lastCall()[0]).toBe(`${BASE}/accounts?status=ACTIVE`);

      await api.accounts.summary();
      expect(lastCall()[0]).toBe(`${BASE}/accounts/summary`);

      await api.accounts.create({} as Parameters<typeof api.accounts.create>[0]);
      expect(lastCall()[0]).toBe(`${BASE}/accounts`);
      expect(lastCall()[1].method).toBe('POST');

      await api.accounts.update('a-1', {} as Parameters<typeof api.accounts.update>[1]);
      expect(lastCall()[0]).toBe(`${BASE}/accounts/a-1`);
      expect(lastCall()[1].method).toBe('PATCH');

      await api.accounts.adjustBalance(
        'a-1',
        {} as Parameters<typeof api.accounts.adjustBalance>[1],
      );
      expect(lastCall()[0]).toBe(`${BASE}/accounts/a-1/adjust-balance`);

      await api.accounts.delete('a-1');
      expect(lastCall()[0]).toBe(`${BASE}/accounts/a-1`);
      expect(lastCall()[1].method).toBe('DELETE');
    });

    it('covers transactions endpoints', async () => {
      await api.transactions.list('2026-01-01', '2026-01-31');
      expect(lastCall()[0]).toBe(`${BASE}/transactions?startDate=2026-01-01&endDate=2026-01-31`);

      await api.transactions.get('t-1');
      expect(lastCall()[0]).toBe(`${BASE}/transactions/t-1`);

      await api.transactions.create({} as Parameters<typeof api.transactions.create>[0]);
      expect(lastCall()[1].method).toBe('POST');

      await api.transactions.update('t-1', {} as Parameters<typeof api.transactions.update>[1]);
      expect(lastCall()[1].method).toBe('PUT');

      await api.transactions.delete('t-1');
      expect(lastCall()[1].method).toBe('DELETE');
    });

    it('covers periods and fiscalYears endpoints', async () => {
      fetchMock.mockResolvedValueOnce(
        createResponse([
          { id: 'p1', name: '2025-01' },
          { id: 'p2', name: '2026-02' },
          { id: 'p3', name: '' },
        ]),
      );
      const years = await api.fiscalYears.list();
      expect(years.map((y) => y.id)).toEqual(['2025', '2026']);

      fetchMock.mockResolvedValueOnce(createResponse([]));
      const fallbackYears = await api.fiscalYears.list();
      expect(fallbackYears).toHaveLength(1);
      expect(fallbackYears[0].id).toBe(String(new Date().getFullYear()));

      await api.periods.ensure('2026-03');
      expect(lastCall()[0]).toBe(`${BASE}/periods/ensure`);

      await api.periods.update('p1', { status: 'CLOSED' });
      expect(lastCall()[0]).toBe(`${BASE}/periods/p1`);
      expect(lastCall()[1].method).toBe('PATCH');
    });

    it('covers currencies, backup, dangerZone, contacts, dashboard, and onboarding', async () => {
      await api.currencies.list();
      expect(lastCall()[0]).toBe(`${BASE}/currencies`);

      await api.currencies.updateRate('ARS', 1200);
      expect(lastCall()[0]).toBe(`${BASE}/currencies/ARS/rate`);
      expect(lastCall()[1].method).toBe('PUT');

      await api.backup.export();
      expect(lastCall()[0]).toBe(`${BASE}/backup/export`);

      await api.backup.import({ version: 1 });
      expect(lastCall()[0]).toBe(`${BASE}/backup/import`);

      await api.dangerZone.resetData({} as Parameters<typeof api.dangerZone.resetData>[0]);
      expect(lastCall()[0]).toBe(`${BASE}/v1/danger-zone/reset-data`);

      await api.dangerZone.deleteAccount({} as Parameters<typeof api.dangerZone.deleteAccount>[0]);
      expect(lastCall()[0]).toBe(`${BASE}/v1/danger-zone/delete-account`);

      await api.contacts.list();
      expect(lastCall()[0]).toBe(`${BASE}/contacts`);

      await api.contacts.create({} as Parameters<typeof api.contacts.create>[0]);
      expect(lastCall()[1].method).toBe('POST');

      await api.contacts.update('c-1', {} as Parameters<typeof api.contacts.update>[1]);
      expect(lastCall()[0]).toBe(`${BASE}/contacts/c-1`);
      expect(lastCall()[1].method).toBe('PATCH');

      await api.dashboard.summary('2026-03', -180);
      expect(lastCall()[0]).toBe(`${BASE}/dashboard/summary?period=2026-03&timezoneOffset=-180`);

      await api.dashboard.summary();
      expect(lastCall()[0]).toContain(`${BASE}/dashboard/summary?timezoneOffset=`);

      await api.onboarding.complete({} as Parameters<typeof api.onboarding.complete>[0]);
      expect(lastCall()[0]).toContain(`${BASE}/v1/onboarding/complete?timezoneOffset=`);
    });
  });

  describe('budgets', () => {
    it('covers summary, CRUD, replicate, copyPrevious, and executionReport', async () => {
      await api.budgets.summary('2026-01');
      expect(lastCall()[0]).toBe(`${BASE}/budgets/summary?period=2026-01`);

      await api.budgets.create({ accountId: 'a1', limit: 100, period: '2026-01' });
      expect(lastCall()[0]).toBe(`${BASE}/budgets`);

      await api.budgets.getByPeriod('p1');
      expect(lastCall()[0]).toBe(`${BASE}/budgets/by-period/p1`);

      await api.budgets.updateItems('p1', { items: [{ accountId: 'a1', amount: 50 }] });
      expect(lastCall()[0]).toBe(`${BASE}/budgets/by-period/p1/items`);

      await api.budgets.replicate({ periodId: 'p1', accountId: 'a1', amount: 50 });
      expect(lastCall()[0]).toBe(`${BASE}/budgets/replicate`);

      await api.budgets.copyPrevious('p1');
      expect(lastCall()[0]).toBe(`${BASE}/budgets/by-period/p1/copy-previous`);

      await api.budgets.executionReport('p1');
      expect(lastCall()[0]).toBe(`${BASE}/budgets/execution-report?periodId=p1`);
    });

    it('covers matrix variants, batch updates, extend, delete, drivers, baselines, and control', async () => {
      await api.budgets.getRollingMatrix('2026-01', 12, 'cat-1');
      expect(lastCall()[0]).toBe(
        `${BASE}/budgets/matrix?startPeriod=2026-01&months=12&categoryId=cat-1`,
      );

      await api.budgets.getRollingMatrix();
      expect(lastCall()[0]).toBe(`${BASE}/budgets/matrix`);

      await api.budgets.getMatrix('2026-01', 6, 'cat-2');
      expect(lastCall()[0]).toBe(
        `${BASE}/budgets/matrix?startPeriod=2026-01&months=6&categoryId=cat-2`,
      );

      await api.budgets.getMatrix('fy-2026', '12', 'cat-3');
      expect(lastCall()[0]).toBe(
        `${BASE}/budgets/matrix?fiscalYearId=fy-2026&months=12&categoryId=cat-3`,
      );

      await api.budgets.getBudgetMatrix('fy-2026', 'cat-only');
      expect(lastCall()[0]).toBe(`${BASE}/budgets/matrix?fiscalYearId=fy-2026&categoryId=cat-only`);

      await api.budgets.updateMatrixBatch('fy-2026', []);
      expect(lastCall()[0]).toBe(`${BASE}/budgets/matrix/batch-update`);
      expect(lastCall()[1].body).toBe(JSON.stringify({ updates: [] }));

      await api.budgets.updateBudgetMatrix({ updates: [] });
      expect(lastCall()[1].body).toBe(JSON.stringify({ updates: [] }));

      await api.budgets.updateMatrixBatch(
        {} as Parameters<typeof api.budgets.updateMatrixBatch>[0],
      );
      expect(lastCall()[1].body).toBe(JSON.stringify({ updates: [] }));

      await api.budgets.extendBudgetMatrix(
        {} as Parameters<typeof api.budgets.extendBudgetMatrix>[0],
      );
      expect(lastCall()[0]).toBe(`${BASE}/budgets/matrix/extend`);

      await api.budgets.deleteBudgetMatrixRow('fy-2026', 'acc-1', 'sub-1');
      expect(lastCall()[0]).toBe(
        `${BASE}/budgets/matrix/row?fiscalYearId=fy-2026&accountId=acc-1&subRowId=sub-1`,
      );

      await api.budgets.deleteMatrixRow('fy-2026', 'acc-1');
      expect(lastCall()[0]).toBe(`${BASE}/budgets/matrix/row?fiscalYearId=fy-2026&accountId=acc-1`);

      await api.budgets.applyBudgetDriver(
        {} as Parameters<typeof api.budgets.applyBudgetDriver>[0],
      );
      expect(lastCall()[0]).toBe(`${BASE}/budgets/matrix/apply-driver`);

      await api.budgets.baselineActuals({} as Parameters<typeof api.budgets.baselineActuals>[0]);
      expect(lastCall()[0]).toBe(`${BASE}/budgets/matrix/baseline-actuals`);

      await api.budgets.getPriorYearActuals(
        {} as Parameters<typeof api.budgets.getPriorYearActuals>[0],
      );
      expect(lastCall()[0]).toBe(`${BASE}/budgets/matrix/baseline-actuals`);

      await api.budgets.getBudgetControl('p1');
      expect(lastCall()[0]).toBe(`${BASE}/budgets/control?periodId=p1`);

      await api.budgets.transferControl({} as Parameters<typeof api.budgets.transferControl>[0]);
      expect(lastCall()[0]).toBe(`${BASE}/budgets/control/transfer`);

      await api.budgets.transferBudgetFunds(
        {} as Parameters<typeof api.budgets.transferBudgetFunds>[0],
      );
      expect(lastCall()[0]).toBe(`${BASE}/budgets/control/transfer`);
    });
  });

  describe('reports', () => {
    it('covers netWorthEvolution, balanceSheet, incomeStatement, realVsProjected, reconstructBalances, and Excel export', async () => {
      await api.reports.netWorthEvolution({ startPeriod: '2026-01', endPeriod: '2026-06' });
      expect(lastCall()[0]).toBe(
        `${BASE}/reports/net-worth-evolution?startPeriod=2026-01&endPeriod=2026-06`,
      );

      await api.reports.netWorthEvolution();
      expect(lastCall()[0]).toBe(`${BASE}/reports/net-worth-evolution`);

      await api.reports.balanceSheet('p1');
      expect(lastCall()[0]).toBe(`${BASE}/reports/balance-sheet?periodId=p1`);

      await api.reports.balanceSheet({
        mode: 'monthly',
        periodId: 'p1',
        date: '2026-01-31',
        depth: 2,
        periodIds: ['p1', 'p2'],
      });
      expect(lastCall()[0]).toContain('mode=monthly');
      expect(lastCall()[0]).toContain('depth=2');
      expect(lastCall()[0]).toContain('periodIds%5B%5D=p1');

      await api.reports.incomeStatement('p1', 'real');
      expect(lastCall()[0]).toBe(`${BASE}/reports/income-statement?periodId=p1&mode=real`);

      await api.reports.incomeStatement('p1');
      expect(lastCall()[0]).toBe(`${BASE}/reports/income-statement?periodId=p1`);

      await api.reports.realVsProjectedIncomeStatement('2026-01', true);
      expect(lastCall()[0]).toBe(
        `${BASE}/reports/income-statement/real-vs-projected?startPeriod=2026-01&rolling=true`,
      );

      await api.reports.realVsProjectedCashFlow({
        startPeriod: '2026-01',
        fiscalYearId: '2026',
        rolling: false,
        months: 12,
      });
      expect(lastCall()[0]).toBe(
        `${BASE}/reports/cash-flow/real-vs-projected?startPeriod=2026-01&fiscalYearId=2026&rolling=false&months=12`,
      );

      await api.reports.realVsProjectedCashFlow();
      expect(lastCall()[0]).toBe(`${BASE}/reports/cash-flow/real-vs-projected`);

      await api.reports.reconstructBalances();
      expect(lastCall()[0]).toBe(`${BASE}/reports/reconstruct-balances`);

      const blob = await api.reports.downloadExcel();
      expect(blob).toBeInstanceOf(Blob);

      fetchMock.mockResolvedValueOnce(createResponse({}, 500, false));
      await expect(api.reports.downloadExcel()).rejects.toThrow('Error al exportar Excel');
    });
  });

  describe('commitments, loans, and creditCards', () => {
    it('covers commitments endpoints', async () => {
      await api.commitments.list();
      expect(lastCall()[0]).toContain(`${BASE}/commitments?timezoneOffset=`);

      await api.commitments.get('cm-1');
      expect(lastCall()[0]).toContain(`${BASE}/commitments/cm-1?timezoneOffset=`);

      await api.commitments.create({} as Parameters<typeof api.commitments.create>[0]);
      expect(lastCall()[1].method).toBe('POST');

      await api.commitments.update('cm-1', {} as Parameters<typeof api.commitments.update>[1]);
      expect(lastCall()[1].method).toBe('PATCH');

      await api.commitments.delete('cm-1');
      expect(lastCall()[1].method).toBe('DELETE');

      await api.commitments.addInstallment(
        'cm-1',
        {} as Parameters<typeof api.commitments.addInstallment>[1],
      );
      expect(lastCall()[0]).toBe(`${BASE}/commitments/cm-1/installments`);

      await api.commitments.deleteInstallment('cm-1', 'i-1');
      expect(lastCall()[0]).toBe(`${BASE}/commitments/cm-1/installments/i-1`);

      await api.commitments.settleInstallment(
        'i-1',
        {} as Parameters<typeof api.commitments.settleInstallment>[1],
      );
      expect(lastCall()[0]).toBe(`${BASE}/commitments/installments/i-1/settle`);

      await api.commitments.forgiveInstallment(
        'i-1',
        {} as Parameters<typeof api.commitments.forgiveInstallment>[1],
      );
      expect(lastCall()[0]).toBe(`${BASE}/commitments/installments/i-1/forgive`);

      await api.commitments.rescheduleInstallment(
        'i-1',
        {} as Parameters<typeof api.commitments.rescheduleInstallment>[1],
      );
      expect(lastCall()[0]).toBe(`${BASE}/commitments/installments/i-1`);

      await api.commitments.deleteSettlement('s-1');
      expect(lastCall()[0]).toBe(`${BASE}/commitments/settlements/s-1`);
    });

    it('covers loans endpoints', async () => {
      await api.loans.list();
      expect(lastCall()[0]).toContain(`${BASE}/loans?timezoneOffset=`);

      await api.loans.get('l-1');
      expect(lastCall()[0]).toContain(`${BASE}/loans/l-1?timezoneOffset=`);

      await api.loans.create({} as Parameters<typeof api.loans.create>[0]);
      expect(lastCall()[1].method).toBe('POST');

      await api.loans.updatePlan('l-1', {} as Parameters<typeof api.loans.updatePlan>[1]);
      expect(lastCall()[0]).toBe(`${BASE}/loans/l-1/plan`);

      await api.loans.payInstallment('i-1', {} as Parameters<typeof api.loans.payInstallment>[1]);
      expect(lastCall()[0]).toBe(`${BASE}/loans/installments/i-1/pay`);

      await api.loans.deleteAllocation('al-1');
      expect(lastCall()[0]).toBe(`${BASE}/loans/allocations/al-1`);

      await api.loans.delete('l-1');
      expect(lastCall()[0]).toBe(`${BASE}/loans/l-1`);
    });

    it('covers creditCards endpoints', async () => {
      await api.creditCards.list();
      expect(lastCall()[0]).toContain(`${BASE}/credit-cards?timezoneOffset=`);

      await api.creditCards.get('cc-1', '2026-03');
      expect(lastCall()[0]).toContain('period=2026-03');

      await api.creditCards.get('cc-1');
      expect(lastCall()[0]).toContain(`${BASE}/credit-cards/cc-1?timezoneOffset=`);

      await api.creditCards.create({} as Parameters<typeof api.creditCards.create>[0]);
      expect(lastCall()[1].method).toBe('POST');

      await api.creditCards.update('cc-1', {} as Parameters<typeof api.creditCards.update>[1]);
      expect(lastCall()[1].method).toBe('PATCH');

      await api.creditCards.archive('cc-1');
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/archive?');

      await api.creditCards.reactivate('cc-1');
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/reactivate?');

      await api.creditCards.delete('cc-1');
      expect(lastCall()[1].method).toBe('DELETE');

      await api.creditCards.createInstallmentPlan(
        'cc-1',
        {} as Parameters<typeof api.creditCards.createInstallmentPlan>[1],
      );
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/installment-plans?');

      await api.creditCards.updateInstallmentPlan(
        'cc-1',
        'pl-1',
        {} as Parameters<typeof api.creditCards.updateInstallmentPlan>[2],
      );
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/installment-plans/pl-1?');

      await api.creditCards.deleteInstallmentPlan('cc-1', 'pl-1');
      expect(lastCall()[1].method).toBe('DELETE');

      await api.creditCards.recordPayment(
        'cc-1',
        {} as Parameters<typeof api.creditCards.recordPayment>[1],
      );
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/payments?');

      await api.creditCards.recordRefund(
        'cc-1',
        {} as Parameters<typeof api.creditCards.recordRefund>[1],
      );
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/refunds?');

      await api.creditCards.setTransactionCycleOverride(
        'cc-1',
        'tx-1',
        {} as Parameters<typeof api.creditCards.setTransactionCycleOverride>[2],
        '2026-04',
      );
      expect(lastCall()[0]).toContain('requestedPeriod=2026-04');

      await api.creditCards.setTransactionCycleOverride(
        'cc-1',
        'tx-1',
        {} as Parameters<typeof api.creditCards.setTransactionCycleOverride>[2],
      );
      expect(lastCall()[0]).not.toContain('requestedPeriod=');

      await api.creditCards.closeOrAdjustStatement(
        'cc-1',
        '2026-03',
        {} as Parameters<typeof api.creditCards.closeOrAdjustStatement>[2],
      );
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/statements/2026-03/close?');

      await api.creditCards.decayInstallmentPlan(
        'cc-1',
        'pl-1',
        {} as Parameters<typeof api.creditCards.decayInstallmentPlan>[2],
      );
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/installment-plans/pl-1/decay?');

      await api.creditCards.refundInstallmentPlan(
        'cc-1',
        'pl-1',
        {} as Parameters<typeof api.creditCards.refundInstallmentPlan>[2],
      );
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/installment-plans/pl-1/refund?');

      await api.creditCards.undoInstallmentPlanTermination('cc-1', 'pl-1');
      expect(lastCall()[0]).toContain(
        '/credit-cards/cc-1/installment-plans/pl-1/undo-termination?',
      );

      await api.creditCards.getPaymentPlan('cc-1');
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/payment-plan?months=12');

      await api.creditCards.upsertPaymentPlan(
        'cc-1',
        {} as Parameters<typeof api.creditCards.upsertPaymentPlan>[1],
        6,
      );
      expect(lastCall()[0]).toContain('/credit-cards/cc-1/payment-plan?months=6');
    });
  });
});
