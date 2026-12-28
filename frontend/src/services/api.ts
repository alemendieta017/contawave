import {
  CreateAccountRequest,
  UpdateAccountRequest,
  AdjustAccountBalanceRequest,
  CreateTransactionRequest,
  UpdateTransactionRequest,
  RollingBudgetMatrixResponse,
  UpdateBudgetMatrixRequest,
  BatchUpdateBudgetMatrixRequest,
  BatchUpdateBudgetMatrixResponse,
  ExtendBudgetMatrixRequest,
  ExtendBudgetMatrixResponse,
  MatrixCellUpdate,
  ApplyBudgetDriverRequest,
  ApplyBudgetDriverResponse,
  BaselineActualsRequest,
  BaselineActualsResponse,
  BudgetControlResponse,
  TransferBudgetFundsRequest,
  TransferBudgetFundsResponse,
  FactoryResetRequest,
  DeleteAccountRequest,
  DangerZoneResponse,
  EnsurePeriodResponse,
  PeriodResponse,
  NetWorthEvolutionResponse,
  DashboardSummaryResponse,
  ContactDto,
  CreateContactRequest,
  UpdateContactRequest,
  CommitmentsListResponse,
  CommitmentDto,
  CreateCommitmentRequest,
  UpdateCommitmentRequest,
  AddCommitmentInstallmentRequest,
  SettleCommitmentInstallmentRequest,
  ForgiveCommitmentInstallmentRequest,
  RescheduleCommitmentInstallmentRequest,
  LoansListResponse,
  LoanDto,
  CreateLoanRequest,
  UpdateLoanPlanRequest,
  PayLoanInstallmentRequest,
  DeleteLoanResponse,
  CreditCardsListResponse,
  CreditCardDetailResponse,
  CreateCreditCardRequest,
  UpdateCreditCardRequest,
  CreateCreditCardInstallmentPlanRequest,
  UpdateCreditCardInstallmentPlanRequest,
  RecordCreditCardPaymentRequest,
  RecordCreditCardRefundRequest,
  SetTransactionCycleOverrideRequest,
  CloseOrAdjustStatementRequest,
  DecayInstallmentPlanRequest,
  RefundInstallmentPlanRequest,
  UpsertCreditCardPaymentPlanRequest,
  CreditCardPaymentPlanResponse,
  AuthResponse,
  UserProfile,
  CompleteOnboardingRequest,
  CompleteOnboardingResponse,
} from '@sistema-contable/shared';

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

let memoryAccessToken: string | null = null;
let refreshPromise: Promise<AuthResponse | null> | null = null;

export interface SessionCallbacks {
  onRefreshed?: (session: AuthResponse) => void;
  onExpired?: () => void;
}

let sessionCallbacks: SessionCallbacks = {};

export function setAccessToken(token: string | null): void {
  memoryAccessToken = token;
}

export function getAccessToken(): string | null {
  return memoryAccessToken;
}

export function setSessionCallbacks(callbacks: SessionCallbacks): void {
  sessionCallbacks = callbacks;
}

export interface ApiFetchOptions extends RequestInit {
  skipAuthRefresh?: boolean;
}

async function executeSingleFlightRefresh(): Promise<AuthResponse | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await apiFetch(`${API_BASE_URL}/v1/auth/refresh`, {
          method: 'POST',
          skipAuthRefresh: true,
        });
        if (!res.ok) {
          setAccessToken(null);
          return null;
        }
        const data = (await res.json()) as AuthResponse;
        if (data?.access_token) {
          setAccessToken(data.access_token);
          return data;
        }
        setAccessToken(null);
        return null;
      } catch {
        setAccessToken(null);
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiFetch(
  input: string,
  init: ApiFetchOptions = {},
  _isRetry = false,
): Promise<Response> {
  const { skipAuthRefresh = false, ...fetchInit } = init;
  const headers = new Headers(fetchInit.headers);
  if (!headers.has('Content-Type') && !(fetchInit.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAccessToken) {
    headers.set('Authorization', `Bearer ${memoryAccessToken}`);
  }

  const response = await fetch(input, {
    ...fetchInit,
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && !_isRetry && !skipAuthRefresh) {
    const refreshed = await executeSingleFlightRefresh();
    if (refreshed?.access_token) {
      sessionCallbacks.onRefreshed?.(refreshed);
      return apiFetch(input, init, true);
    }
    setAccessToken(null);
    sessionCallbacks.onExpired?.();
  }

  return response;
}

async function handleResponse(response: Response) {
  if (!response.ok) {
    let errorMessage = 'An error occurred';
    let errorCode: string | undefined;
    try {
      const errorData = await response.json();
      errorMessage = errorData.message || errorMessage;
      errorCode = errorData.code;
    } catch {
      // Ignore if response is not JSON
    }
    const error = new Error(errorMessage) as Error & { status?: number; code?: string };
    error.status = response.status;
    error.code = errorCode;
    throw error;
  }
  if (response.status === 204) {
    return null;
  }
  return response.json();
}

async function authenticate(path: string, body: unknown): Promise<AuthResponse> {
  const res = await apiFetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    body: JSON.stringify(body),
    skipAuthRefresh: true,
  });
  const result = (await handleResponse(res)) as AuthResponse;
  if (result?.access_token) {
    setAccessToken(result.access_token);
  }
  return result;
}

export const api = {
  auth: {
    async register(data: {
      fullName: string;
      email: string;
      password: string;
    }): Promise<AuthResponse> {
      return authenticate('/v1/auth/register', data);
    },

    async login(data: { email: string; password: string }): Promise<AuthResponse> {
      return authenticate('/v1/auth/login', data);
    },

    async google(idToken: string): Promise<AuthResponse> {
      return authenticate('/v1/auth/google', { idToken });
    },

    async refresh(): Promise<AuthResponse | null> {
      return executeSingleFlightRefresh();
    },

    async me(): Promise<UserProfile> {
      const res = await apiFetch(`${API_BASE_URL}/v1/auth/me`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async changePassword(data: { currentPassword: string; newPassword: string }) {
      const res = await apiFetch(`${API_BASE_URL}/v1/auth/change-password`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async setPassword(data: { newPassword: string }): Promise<{ message: string }> {
      const res = await apiFetch(`${API_BASE_URL}/v1/auth/set-password`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async forgotPassword(data: { email: string }) {
      const res = await apiFetch(`${API_BASE_URL}/v1/auth/forgot-password`, {
        method: 'POST',
        body: JSON.stringify(data),
        skipAuthRefresh: true,
      });
      return handleResponse(res);
    },

    async resetPassword(data: { token: string; newPassword: string }) {
      const res = await apiFetch(`${API_BASE_URL}/v1/auth/reset-password`, {
        method: 'POST',
        body: JSON.stringify(data),
        skipAuthRefresh: true,
      });
      return handleResponse(res);
    },

    async logout(): Promise<void> {
      try {
        await apiFetch(`${API_BASE_URL}/v1/auth/logout`, {
          method: 'POST',
          skipAuthRefresh: true,
        });
      } catch {
        // Ignore network errors on logout; always clear local memory token
      } finally {
        setAccessToken(null);
      }
    },

    async logoutAll(): Promise<{ success: boolean }> {
      try {
        const res = await apiFetch(`${API_BASE_URL}/v1/auth/logout-all`, {
          method: 'POST',
        });
        return await handleResponse(res);
      } finally {
        setAccessToken(null);
      }
    },
  },

  accounts: {
    async list(status?: 'ACTIVE' | 'INACTIVE' | 'ALL') {
      const url = new URL(`${API_BASE_URL}/accounts`);
      if (status) {
        url.searchParams.append('status', status);
      }
      const res = await apiFetch(url.toString(), {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async summary() {
      const res = await apiFetch(`${API_BASE_URL}/accounts/summary`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async create(data: CreateAccountRequest) {
      const res = await apiFetch(`${API_BASE_URL}/accounts`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async update(id: string, data: UpdateAccountRequest) {
      const res = await apiFetch(`${API_BASE_URL}/accounts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async adjustBalance(id: string, data: AdjustAccountBalanceRequest) {
      const res = await apiFetch(`${API_BASE_URL}/accounts/${id}/adjust-balance`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async delete(id: string) {
      const res = await apiFetch(`${API_BASE_URL}/accounts/${id}`, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },
  },

  transactions: {
    async list(startDate?: string, endDate?: string) {
      const url = new URL(`${API_BASE_URL}/transactions`);
      if (startDate) url.searchParams.append('startDate', startDate);
      if (endDate) url.searchParams.append('endDate', endDate);

      const res = await apiFetch(url.toString(), {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async get(id: string) {
      const res = await apiFetch(`${API_BASE_URL}/transactions/${id}`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async create(data: CreateTransactionRequest) {
      const res = await apiFetch(`${API_BASE_URL}/transactions`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async update(id: string, data: UpdateTransactionRequest) {
      const res = await apiFetch(`${API_BASE_URL}/transactions/${id}`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async delete(id: string) {
      const res = await apiFetch(`${API_BASE_URL}/transactions/${id}`, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },
  },

  budgets: {
    async summary(period: string) {
      const res = await apiFetch(`${API_BASE_URL}/budgets/summary?period=${period}`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async create(data: { accountId: string; limit: number; period: string }) {
      const res = await apiFetch(`${API_BASE_URL}/budgets`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async getByPeriod(periodId: string) {
      const res = await apiFetch(`${API_BASE_URL}/budgets/by-period/${periodId}`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async updateItems(
      periodId: string,
      data: { items: Array<{ accountId: string; amount: number }> },
    ) {
      const res = await apiFetch(`${API_BASE_URL}/budgets/by-period/${periodId}/items`, {
        method: 'PUT',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async replicate(data: { periodId: string; accountId: string; amount: number }) {
      const res = await apiFetch(`${API_BASE_URL}/budgets/replicate`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async copyPrevious(periodId: string) {
      const res = await apiFetch(`${API_BASE_URL}/budgets/by-period/${periodId}/copy-previous`, {
        method: 'POST',
      });
      return handleResponse(res);
    },

    async executionReport(periodId: string) {
      const res = await apiFetch(`${API_BASE_URL}/budgets/execution-report?periodId=${periodId}`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async getRollingMatrix(
      startPeriod?: string,
      months?: number,
      categoryId?: string,
    ): Promise<RollingBudgetMatrixResponse> {
      let url = `${API_BASE_URL}/budgets/matrix`;
      const params = new URLSearchParams();
      if (startPeriod) params.append('startPeriod', startPeriod);
      if (months) params.append('months', String(months));
      if (categoryId) params.append('categoryId', categoryId);

      const qs = params.toString();
      if (qs) url += `?${qs}`;

      const res = await apiFetch(url, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async getMatrix(
      startPeriodOrFiscalYear?: string,
      monthsOrCategory?: number | string,
      categoryIdParam?: string,
    ): Promise<RollingBudgetMatrixResponse> {
      let url = `${API_BASE_URL}/budgets/matrix`;
      const params = new URLSearchParams();
      if (startPeriodOrFiscalYear) {
        if (/^\d{4}-(0[1-9]|1[0-2])$/.test(startPeriodOrFiscalYear)) {
          params.append('startPeriod', startPeriodOrFiscalYear);
        } else {
          params.append('fiscalYearId', startPeriodOrFiscalYear);
        }
      }
      if (typeof monthsOrCategory === 'number') {
        params.append('months', String(monthsOrCategory));
        if (categoryIdParam) params.append('categoryId', categoryIdParam);
      } else if (typeof monthsOrCategory === 'string') {
        if (/^\d+$/.test(monthsOrCategory)) {
          params.append('months', monthsOrCategory);
          if (categoryIdParam) params.append('categoryId', categoryIdParam);
        } else {
          params.append('categoryId', monthsOrCategory);
        }
      }

      const qs = params.toString();
      if (qs) url += `?${qs}`;

      const res = await apiFetch(url, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async getBudgetMatrix(
      startPeriodOrFiscalYear?: string,
      monthsOrCategory?: number | string,
      categoryIdParam?: string,
    ): Promise<RollingBudgetMatrixResponse> {
      return this.getMatrix(startPeriodOrFiscalYear, monthsOrCategory, categoryIdParam);
    },

    async updateMatrixBatch(
      dataOrFiscalYear: string | BatchUpdateBudgetMatrixRequest | UpdateBudgetMatrixRequest,
      updates?: MatrixCellUpdate[],
    ): Promise<BatchUpdateBudgetMatrixResponse> {
      const body =
        typeof dataOrFiscalYear === 'string'
          ? { updates: updates || [] }
          : Array.isArray((dataOrFiscalYear as any).updates)
            ? dataOrFiscalYear
            : { updates: [] };
      const res = await apiFetch(`${API_BASE_URL}/budgets/matrix/batch-update`, {
        method: 'PUT',
        body: JSON.stringify(body),
      });
      return handleResponse(res);
    },

    async updateBudgetMatrix(
      dataOrFiscalYear: string | BatchUpdateBudgetMatrixRequest | UpdateBudgetMatrixRequest,
      updates?: MatrixCellUpdate[],
    ): Promise<BatchUpdateBudgetMatrixResponse> {
      return this.updateMatrixBatch(dataOrFiscalYear, updates);
    },

    async extendBudgetMatrix(data: ExtendBudgetMatrixRequest): Promise<ExtendBudgetMatrixResponse> {
      const res = await apiFetch(`${API_BASE_URL}/budgets/matrix/extend`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async deleteMatrixRow(
      fiscalYearId: string,
      accountId: string,
      subRowId?: string | null,
    ): Promise<{ success: boolean }> {
      let url = `${API_BASE_URL}/budgets/matrix/row?fiscalYearId=${encodeURIComponent(fiscalYearId)}&accountId=${encodeURIComponent(accountId)}`;
      if (subRowId) {
        url += `&subRowId=${encodeURIComponent(subRowId)}`;
      }
      const res = await apiFetch(url, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },

    async deleteBudgetMatrixRow(
      fiscalYearId: string,
      accountId: string,
      subRowId?: string | null,
    ): Promise<{ success: boolean }> {
      return this.deleteMatrixRow(fiscalYearId, accountId, subRowId);
    },

    async applyDriver(data: ApplyBudgetDriverRequest): Promise<ApplyBudgetDriverResponse> {
      const res = await apiFetch(`${API_BASE_URL}/budgets/matrix/apply-driver`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async applyBudgetDriver(data: ApplyBudgetDriverRequest): Promise<ApplyBudgetDriverResponse> {
      return this.applyDriver(data);
    },

    async getBaselineActuals(data: BaselineActualsRequest): Promise<BaselineActualsResponse> {
      const res = await apiFetch(`${API_BASE_URL}/budgets/matrix/baseline-actuals`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async baselineActuals(data: BaselineActualsRequest): Promise<BaselineActualsResponse> {
      return this.getBaselineActuals(data);
    },

    async getPriorYearActuals(data: BaselineActualsRequest): Promise<BaselineActualsResponse> {
      return this.getBaselineActuals(data);
    },

    async getControl(periodId: string): Promise<BudgetControlResponse> {
      const res = await apiFetch(
        `${API_BASE_URL}/budgets/control?periodId=${encodeURIComponent(periodId)}`,
        {
          method: 'GET',
        },
      );
      return handleResponse(res);
    },

    async getBudgetControl(periodId: string): Promise<BudgetControlResponse> {
      return this.getControl(periodId);
    },

    async transferFunds(data: TransferBudgetFundsRequest): Promise<TransferBudgetFundsResponse> {
      const res = await apiFetch(`${API_BASE_URL}/budgets/control/transfer`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async transferControl(data: TransferBudgetFundsRequest): Promise<TransferBudgetFundsResponse> {
      return this.transferFunds(data);
    },

    async transferBudgetFunds(
      data: TransferBudgetFundsRequest,
    ): Promise<TransferBudgetFundsResponse> {
      return this.transferFunds(data);
    },
  },

  reports: {
    async netWorthEvolution(options?: {
      startPeriod?: string;
      endPeriod?: string;
    }): Promise<NetWorthEvolutionResponse> {
      let url = `${API_BASE_URL}/reports/net-worth-evolution`;
      const queryParams = new URLSearchParams();
      if (options?.startPeriod) queryParams.append('startPeriod', options.startPeriod);
      if (options?.endPeriod) queryParams.append('endPeriod', options.endPeriod);
      const qs = queryParams.toString();
      if (qs) url += `?${qs}`;
      const res = await apiFetch(url, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async balanceSheet(
      options:
        | { mode?: string; periodId?: string; date?: string; periodIds?: string[]; depth?: number }
        | string,
    ) {
      let url = `${API_BASE_URL}/reports/balance-sheet`;
      if (typeof options === 'string') {
        url += `?periodId=${options}`;
      } else {
        const queryParams = new URLSearchParams();
        if (options.mode) queryParams.append('mode', options.mode);
        if (options.periodId) queryParams.append('periodId', options.periodId);
        if (options.date) queryParams.append('date', options.date);
        if (options.depth) queryParams.append('depth', options.depth.toString());
        if (options.periodIds && Array.isArray(options.periodIds)) {
          options.periodIds.forEach((id) => queryParams.append('periodIds[]', id));
        }
        url += `?${queryParams.toString()}`;
      }
      const res = await apiFetch(url, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async incomeStatement(periodId: string, mode?: 'real' | 'projected') {
      let url = `${API_BASE_URL}/reports/income-statement?periodId=${encodeURIComponent(periodId)}`;
      if (mode) {
        url += `&mode=${encodeURIComponent(mode)}`;
      }
      const res = await apiFetch(url, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async realVsProjectedIncomeStatement(
      options?:
        | string
        | { startPeriod?: string; fiscalYearId?: string; rolling?: boolean; months?: number },
      rolling?: boolean,
    ) {
      let url = `${API_BASE_URL}/reports/income-statement/real-vs-projected`;
      const queryParams = new URLSearchParams();
      if (typeof options === 'string') {
        queryParams.append('startPeriod', options);
        if (rolling !== undefined) queryParams.append('rolling', rolling.toString());
      } else if (options) {
        if (options.startPeriod) queryParams.append('startPeriod', options.startPeriod);
        if (options.fiscalYearId) queryParams.append('fiscalYearId', options.fiscalYearId);
        if (options.rolling !== undefined)
          queryParams.append('rolling', options.rolling.toString());
        if (options.months !== undefined) queryParams.append('months', options.months.toString());
      }
      const qs = queryParams.toString();
      if (qs) url += `?${qs}`;
      const res = await apiFetch(url, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async realVsProjectedCashFlow(
      options?:
        | string
        | { startPeriod?: string; fiscalYearId?: string; rolling?: boolean; months?: number },
      rolling?: boolean,
    ) {
      let url = `${API_BASE_URL}/reports/cash-flow/real-vs-projected`;
      const queryParams = new URLSearchParams();
      if (typeof options === 'string') {
        queryParams.append('startPeriod', options);
        if (rolling !== undefined) queryParams.append('rolling', rolling.toString());
      } else if (options) {
        if (options.startPeriod) queryParams.append('startPeriod', options.startPeriod);
        if (options.fiscalYearId) queryParams.append('fiscalYearId', options.fiscalYearId);
        if (options.rolling !== undefined)
          queryParams.append('rolling', options.rolling.toString());
        if (options.months !== undefined) queryParams.append('months', options.months.toString());
      }
      const qs = queryParams.toString();
      if (qs) url += `?${qs}`;
      const res = await apiFetch(url, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async reconstructBalances() {
      const res = await apiFetch(`${API_BASE_URL}/reports/reconstruct-balances`, {
        method: 'POST',
      });
      return handleResponse(res);
    },

    async downloadExcel(): Promise<Blob> {
      const res = await apiFetch(`${API_BASE_URL}/reports/excel`, {
        method: 'GET',
      });
      if (!res.ok) {
        throw new Error('Error al exportar Excel');
      }
      return res.blob();
    },
  },

  periods: {
    async list(): Promise<PeriodResponse[]> {
      const res = await apiFetch(`${API_BASE_URL}/periods`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async ensure(period: string): Promise<EnsurePeriodResponse> {
      const res = await apiFetch(`${API_BASE_URL}/periods/ensure`, {
        method: 'POST',
        body: JSON.stringify({ period }),
      });
      return handleResponse(res);
    },

    async update(
      id: string,
      data: { status: 'OPEN' | 'CLOSED' | 'PLANNING' },
    ): Promise<PeriodResponse> {
      const res = await apiFetch(`${API_BASE_URL}/periods/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },
  },

  fiscalYears: {
    async list(): Promise<any[]> {
      const periods = await api.periods.list();
      const yearsSet = new Set(periods.map((p) => (p.name ? p.name.substring(0, 4) : '2026')));
      if (yearsSet.size === 0) {
        const currentYear = new Date().getFullYear().toString();
        yearsSet.add(currentYear);
      }
      return Array.from(yearsSet).map((y) => ({
        id: y,
        name: y,
        year: Number(y),
        status: 'OPEN',
      }));
    },
  },

  currencies: {
    async list() {
      const res = await apiFetch(`${API_BASE_URL}/currencies`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async updateRate(id: string, rateToBase: number) {
      const res = await apiFetch(`${API_BASE_URL}/currencies/${id}/rate`, {
        method: 'PUT',
        body: JSON.stringify({ rateToBase }),
      });
      return handleResponse(res);
    },
  },

  backup: {
    async export() {
      const res = await apiFetch(`${API_BASE_URL}/backup/export`, {
        method: 'GET',
      });
      return handleResponse(res);
    },

    async import(data: any) {
      const res = await apiFetch(`${API_BASE_URL}/backup/import`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },
  },

  dangerZone: {
    async resetData(data: FactoryResetRequest): Promise<DangerZoneResponse> {
      const res = await apiFetch(`${API_BASE_URL}/v1/danger-zone/reset-data`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async deleteAccount(data: DeleteAccountRequest): Promise<DangerZoneResponse> {
      const res = await apiFetch(`${API_BASE_URL}/v1/danger-zone/delete-account`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },
  },

  contacts: {
    async list(): Promise<ContactDto[]> {
      const res = await apiFetch(`${API_BASE_URL}/contacts`, {});
      return handleResponse(res);
    },

    async create(data: CreateContactRequest): Promise<ContactDto> {
      const res = await apiFetch(`${API_BASE_URL}/contacts`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async update(id: string, data: UpdateContactRequest): Promise<ContactDto> {
      const res = await apiFetch(`${API_BASE_URL}/contacts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async delete(id: string): Promise<void> {
      const res = await apiFetch(`${API_BASE_URL}/contacts/${id}`, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },
  },

  commitments: {
    async list(): Promise<CommitmentsListResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(`${API_BASE_URL}/commitments?timezoneOffset=${tzOffset}`, {});
      return handleResponse(res);
    },

    async get(id: string): Promise<CommitmentDto> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/commitments/${id}?timezoneOffset=${tzOffset}`,
        {},
      );
      return handleResponse(res);
    },

    async create(data: CreateCommitmentRequest): Promise<CommitmentDto> {
      const res = await apiFetch(`${API_BASE_URL}/commitments`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async update(id: string, data: UpdateCommitmentRequest): Promise<CommitmentDto> {
      const res = await apiFetch(`${API_BASE_URL}/commitments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async delete(id: string): Promise<{ success: boolean }> {
      const res = await apiFetch(`${API_BASE_URL}/commitments/${id}`, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },

    async addInstallment(
      commitmentId: string,
      data: AddCommitmentInstallmentRequest,
    ): Promise<CommitmentDto> {
      const res = await apiFetch(`${API_BASE_URL}/commitments/${commitmentId}/installments`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async deleteInstallment(commitmentId: string, installmentId: string): Promise<CommitmentDto> {
      const res = await apiFetch(
        `${API_BASE_URL}/commitments/${commitmentId}/installments/${installmentId}`,
        {
          method: 'DELETE',
        },
      );
      return handleResponse(res);
    },

    async settleInstallment(
      installmentId: string,
      data: SettleCommitmentInstallmentRequest,
    ): Promise<CommitmentDto> {
      const res = await apiFetch(
        `${API_BASE_URL}/commitments/installments/${installmentId}/settle`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async forgiveInstallment(
      installmentId: string,
      data: ForgiveCommitmentInstallmentRequest,
    ): Promise<CommitmentDto> {
      const res = await apiFetch(
        `${API_BASE_URL}/commitments/installments/${installmentId}/forgive`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async rescheduleInstallment(
      installmentId: string,
      data: RescheduleCommitmentInstallmentRequest,
    ): Promise<CommitmentDto> {
      const res = await apiFetch(`${API_BASE_URL}/commitments/installments/${installmentId}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async deleteSettlement(settlementId: string): Promise<CommitmentDto> {
      const res = await apiFetch(`${API_BASE_URL}/commitments/settlements/${settlementId}`, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },
  },

  loans: {
    async list(): Promise<LoansListResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(`${API_BASE_URL}/loans?timezoneOffset=${tzOffset}`, {});
      return handleResponse(res);
    },

    async get(id: string): Promise<LoanDto> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(`${API_BASE_URL}/loans/${id}?timezoneOffset=${tzOffset}`, {});
      return handleResponse(res);
    },

    async create(data: CreateLoanRequest): Promise<LoanDto> {
      const res = await apiFetch(`${API_BASE_URL}/loans`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async updatePlan(id: string, data: UpdateLoanPlanRequest): Promise<LoanDto> {
      const res = await apiFetch(`${API_BASE_URL}/loans/${id}/plan`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async payInstallment(installmentId: string, data: PayLoanInstallmentRequest): Promise<LoanDto> {
      const res = await apiFetch(`${API_BASE_URL}/loans/installments/${installmentId}/pay`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async deleteAllocation(allocationId: string): Promise<LoanDto> {
      const res = await apiFetch(`${API_BASE_URL}/loans/allocations/${allocationId}`, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },

    async delete(id: string): Promise<DeleteLoanResponse> {
      const res = await apiFetch(`${API_BASE_URL}/loans/${id}`, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },
  },

  creditCards: {
    async list(): Promise<CreditCardsListResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(`${API_BASE_URL}/credit-cards?timezoneOffset=${tzOffset}`, {});
      return handleResponse(res);
    },

    async get(id: string, period?: string): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const params = new URLSearchParams({ timezoneOffset: String(tzOffset) });
      if (period) params.set('period', period);
      const res = await apiFetch(`${API_BASE_URL}/credit-cards/${id}?${params.toString()}`, {});
      return handleResponse(res);
    },

    async create(data: CreateCreditCardRequest): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(`${API_BASE_URL}/credit-cards?timezoneOffset=${tzOffset}`, {
        method: 'POST',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async update(id: string, data: UpdateCreditCardRequest): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(`${API_BASE_URL}/credit-cards/${id}?timezoneOffset=${tzOffset}`, {
        method: 'PATCH',
        body: JSON.stringify(data),
      });
      return handleResponse(res);
    },

    async archive(id: string): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/archive?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
        },
      );
      return handleResponse(res);
    },

    async reactivate(id: string): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/reactivate?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
        },
      );
      return handleResponse(res);
    },

    async delete(id: string): Promise<{ success: boolean; action: 'DELETED' }> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(`${API_BASE_URL}/credit-cards/${id}?timezoneOffset=${tzOffset}`, {
        method: 'DELETE',
      });
      return handleResponse(res);
    },

    async createInstallmentPlan(
      id: string,
      data: CreateCreditCardInstallmentPlanRequest,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/installment-plans?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async updateInstallmentPlan(
      id: string,
      planId: string,
      data: UpdateCreditCardInstallmentPlanRequest,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/installment-plans/${planId}?timezoneOffset=${tzOffset}`,
        {
          method: 'PATCH',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async deleteInstallmentPlan(id: string, planId: string): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/installment-plans/${planId}?timezoneOffset=${tzOffset}`,
        {
          method: 'DELETE',
        },
      );
      return handleResponse(res);
    },

    async recordPayment(
      id: string,
      data: RecordCreditCardPaymentRequest,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/payments?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async recordRefund(
      id: string,
      data: RecordCreditCardRefundRequest,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/refunds?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async setTransactionCycleOverride(
      id: string,
      txId: string,
      data: SetTransactionCycleOverrideRequest,
      requestedPeriod?: string,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const params = new URLSearchParams({ timezoneOffset: String(tzOffset) });
      if (requestedPeriod) params.set('requestedPeriod', requestedPeriod);
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/transactions/${txId}/cycle-override?${params.toString()}`,
        {
          method: 'PUT',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async closeOrAdjustStatement(
      id: string,
      period: string,
      data: CloseOrAdjustStatementRequest,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/statements/${period}/close?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async decayInstallmentPlan(
      id: string,
      planId: string,
      data: DecayInstallmentPlanRequest,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/installment-plans/${planId}/decay?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async refundInstallmentPlan(
      id: string,
      planId: string,
      data: RefundInstallmentPlanRequest,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/installment-plans/${planId}/refund?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },

    async undoInstallmentPlanTermination(
      id: string,
      planId: string,
    ): Promise<CreditCardDetailResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/installment-plans/${planId}/undo-termination?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
        },
      );
      return handleResponse(res);
    },

    async getPaymentPlan(id: string, months = 12): Promise<CreditCardPaymentPlanResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/payment-plan?months=${months}&timezoneOffset=${tzOffset}`,
        {},
      );
      return handleResponse(res);
    },

    async upsertPaymentPlan(
      id: string,
      data: UpsertCreditCardPaymentPlanRequest,
      months = 12,
    ): Promise<CreditCardPaymentPlanResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/credit-cards/${id}/payment-plan?months=${months}&timezoneOffset=${tzOffset}`,
        {
          method: 'PUT',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },
  },
  dashboard: {
    async summary(period?: string, timezoneOffset?: number): Promise<DashboardSummaryResponse> {
      const params = new URLSearchParams();
      if (period) params.set('period', period);
      const offset = timezoneOffset ?? new Date().getTimezoneOffset();
      params.set('timezoneOffset', String(offset));
      const res = await apiFetch(`${API_BASE_URL}/dashboard/summary?${params.toString()}`, {
        method: 'GET',
      });
      return handleResponse(res);
    },
  },
  onboarding: {
    async complete(data: CompleteOnboardingRequest): Promise<CompleteOnboardingResponse> {
      const tzOffset = new Date().getTimezoneOffset();
      const res = await apiFetch(
        `${API_BASE_URL}/v1/onboarding/complete?timezoneOffset=${tzOffset}`,
        {
          method: 'POST',
          body: JSON.stringify(data),
        },
      );
      return handleResponse(res);
    },
  },
  baseUrl: API_BASE_URL,
};
