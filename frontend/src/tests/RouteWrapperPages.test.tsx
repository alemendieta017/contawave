import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { CreditCardDetailResponse, LoanDto } from '@sistema-contable/shared';
import { api } from '../services/api';
import type { AccountOption } from '../types/account';
import CashFlowForecastPage from '../app/reports/cash-flow/page';
import ForecastRedirectPage from '../app/reports/forecast/page';
import IncomeStatementForecastPage from '../app/reports/income-statement/forecast/page';
import NewLoanPage from '../app/loans/new/page';
import EditLoanPage from '../app/loans/[id]/edit/page';
import InstallmentPlanDetailPage from '../app/credit-cards/[id]/installments/[planId]/page';
import NewInstallmentPlanPage from '../app/credit-cards/[id]/installments/new/page';
import CreditCardStatementClosePage from '../app/credit-cards/[id]/statements/[period]/page';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string> = {};
let mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  useParams: () => mockParams,
  useSearchParams: () => mockSearchParams,
}));

jest.mock('../services/api', () => ({
  api: {
    accounts: {
      summary: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
    loans: {
      get: jest.fn(),
    },
    creditCards: {
      get: jest.fn(),
      createInstallmentPlan: jest.fn(),
    },
  },
}));

jest.mock('../components/reports/ForecastReportWorkspace', () => ({
  ForecastReportWorkspace: ({ type }: { type: string }) => (
    <div data-testid="forecast-workspace">{type}</div>
  ),
}));

jest.mock('../components/loans/LoanPlanForm', () => ({
  __esModule: true,
  default: ({
    mode,
    initialLoan,
    initialIntent,
    accounts,
    currencies,
    onAccountsChanged,
  }: {
    mode: string;
    initialLoan?: LoanDto;
    initialIntent?: string;
    accounts: AccountOption[];
    currencies: unknown[];
    onAccountsChanged: (next: AccountOption[]) => void;
  }) => (
    <div data-testid="loan-plan-form">
      <span data-testid="loan-mode">{mode}</span>
      <span data-testid="loan-id">{initialLoan?.id ?? 'none'}</span>
      <span data-testid="loan-intent">{initialIntent ?? 'none'}</span>
      <span data-testid="loan-accounts-count">{accounts.length}</span>
      <span data-testid="loan-currencies-count">{currencies.length}</span>
      <button
        type="button"
        onClick={() => onAccountsChanged([...accounts, { id: 'acc-new' } as AccountOption])}
      >
        Add Account
      </button>
    </div>
  ),
}));

jest.mock('../components/credit-cards/InstallmentPlanDetailWorkspace', () => ({
  InstallmentPlanDetailWorkspace: ({
    detail,
    plan,
    accounts,
    onUpdated,
    onDeleted,
  }: {
    detail: CreditCardDetailResponse;
    plan: { id: string };
    accounts: AccountOption[];
    onUpdated: (next: CreditCardDetailResponse) => void;
    onDeleted: () => void;
  }) => (
    <div data-testid="installment-workspace">
      <span data-testid="plan-id">{plan.id}</span>
      <span data-testid="accounts-count">{accounts.length}</span>
      <button type="button" onClick={() => onUpdated({ ...detail })}>
        Trigger Update
      </button>
      <button type="button" onClick={onDeleted}>
        Trigger Delete
      </button>
    </div>
  ),
}));

jest.mock('../components/credit-cards/CreditCardInstallmentWizard', () => ({
  CreditCardInstallmentWizard: ({
    mode,
    initialValue,
    onCancel,
    onConfirm,
  }: {
    mode: string;
    initialValue?: { description?: string; capitalAmount?: number };
    onCancel: () => void;
    onConfirm: (result: Record<string, unknown>) => Promise<void>;
  }) => (
    <div data-testid="installment-wizard-mock">
      <span data-testid="wizard-mode">{mode}</span>
      <span data-testid="wizard-desc">{initialValue?.description ?? ''}</span>
      <span data-testid="wizard-amount">{String(initialValue?.capitalAmount ?? '')}</span>
      <button
        type="button"
        onClick={() =>
          void onConfirm({
            description: 'TV Cuotas',
            purchaseDate: '2026-10-10',
            startInstallmentNumber: 1,
            installmentsCount: 3,
            firstStatementPeriod: '2026-11',
            withInterest: false,
            annualRate: 0,
            isEstimated: false,
            isPreexisting: false,
            categoryAccountId: 'acc-exp',
            totalCapital: 300000,
            chargeRules: [],
            calculatorMeta: {
              solve: 'pmt',
              typed: { pmt: false, capital: true, rate: true },
              suggestedAnnualRate: 0,
            },
            installments: [],
          })
        }
      >
        Wizard Confirm
      </button>
      <button type="button" onClick={onCancel}>
        Wizard Cancel
      </button>
    </div>
  ),
}));

jest.mock('../components/credit-cards/AdjustStatementWorkspace', () => ({
  AdjustStatementWorkspace: ({
    period,
    initialOpenAdjust,
    accounts,
    onReload,
    onExitToCard,
  }: {
    period: string;
    initialOpenAdjust: boolean;
    accounts: AccountOption[];
    onReload: (targetPeriod?: string) => Promise<void>;
    onExitToCard: () => void;
  }) => (
    <div data-testid="statement-workspace">
      <span data-testid="statement-period">{period}</span>
      <span data-testid="statement-adjust">{String(initialOpenAdjust)}</span>
      <span data-testid="statement-accounts-count">{accounts.length}</span>
      <button type="button" onClick={() => void onReload('2026-04')}>
        Trigger Reload
      </button>
      <button type="button" onClick={onExitToCard}>
        Exit To Card
      </button>
    </div>
  ),
}));

const mockedApi = api as unknown as {
  accounts: { summary: jest.Mock };
  currencies: { list: jest.Mock };
  loans: { get: jest.Mock };
  creditCards: { get: jest.Mock; createInstallmentPlan: jest.Mock };
};

const sampleAccount = { id: 'acc-1', name: 'Banco Principal' } as AccountOption;
const sampleLoan = { id: 'loan-1', name: 'Préstamo Auto' } as LoanDto;
const sampleCardDetail = {
  card: { id: 'card-1', name: 'Visa' },
  installmentPlans: [{ id: 'plan-1', description: 'Laptop' }],
} as unknown as CreditCardDetailResponse;

describe('Report Forecast Pages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearchParams = new URLSearchParams();
  });

  it('renders CashFlowForecastPage with CASH_FLOW workspace', () => {
    render(<CashFlowForecastPage />);
    expect(screen.getByTestId('forecast-workspace')).toHaveTextContent('CASH_FLOW');
  });

  it('renders IncomeStatementForecastPage with INCOME_STATEMENT workspace', () => {
    render(<IncomeStatementForecastPage />);
    expect(screen.getByTestId('forecast-workspace')).toHaveTextContent('INCOME_STATEMENT');
  });

  it('redirects ForecastRedirectPage based on type search param', () => {
    mockSearchParams = new URLSearchParams('type=INCOME_STATEMENT');
    const { rerender } = render(<ForecastRedirectPage />);
    expect(screen.getByText('Redirigiendo a Proyecciones...')).toBeInTheDocument();
    expect(mockReplace).toHaveBeenCalledWith('/reports/income-statement/forecast');

    mockSearchParams = new URLSearchParams();
    rerender(<ForecastRedirectPage />);
    expect(mockReplace).toHaveBeenCalledWith('/reports/cash-flow');
  });
});

describe('Loan Route Wrapper Pages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockSearchParams = new URLSearchParams();
  });

  it('loads data for NewLoanPage and allows updating accounts', async () => {
    mockedApi.accounts.summary.mockResolvedValue({ accounts: [sampleAccount] });
    mockedApi.currencies.list.mockResolvedValue([{ code: 'USD' }]);

    render(<NewLoanPage />);

    await waitFor(() => {
      expect(screen.getByTestId('loan-plan-form')).toBeInTheDocument();
    });

    expect(screen.getByTestId('loan-mode')).toHaveTextContent('create');
    expect(screen.getByTestId('loan-accounts-count')).toHaveTextContent('1');
    expect(screen.getByTestId('loan-currencies-count')).toHaveTextContent('1');

    fireEvent.click(screen.getByRole('button', { name: 'Add Account' }));
    expect(screen.getByTestId('loan-accounts-count')).toHaveTextContent('2');
  });

  it('handles non-array currencies and retry on error in NewLoanPage', async () => {
    mockedApi.accounts.summary.mockRejectedValueOnce(new Error('Fallo de red'));
    mockedApi.currencies.list.mockResolvedValueOnce('invalid');

    render(<NewLoanPage />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Fallo de red');
    });
    expect(screen.getByRole('link', { name: 'Volver a Préstamos' })).toHaveAttribute(
      'href',
      '/loans',
    );

    mockedApi.accounts.summary.mockResolvedValueOnce({ accounts: [] });
    mockedApi.currencies.list.mockResolvedValueOnce(null);
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(screen.getByTestId('loan-currencies-count')).toHaveTextContent('0');
    });
  });

  it('shows fallback error message on non-Error rejection in NewLoanPage', async () => {
    mockedApi.accounts.summary.mockRejectedValueOnce('unknown');
    mockedApi.currencies.list.mockResolvedValueOnce([]);

    render(<NewLoanPage />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'No se pudieron cargar las cuentas y monedas.',
      );
    });
  });

  it('loads EditLoanPage with prepay intent and updates accounts', async () => {
    mockParams = { id: 'loan-1' };
    mockSearchParams = new URLSearchParams('intent=prepay');
    mockedApi.loans.get.mockResolvedValue(sampleLoan);
    mockedApi.accounts.summary.mockResolvedValue({ accounts: [sampleAccount] });
    mockedApi.currencies.list.mockResolvedValue([{ code: 'ARS' }]);

    render(<EditLoanPage />);

    await waitFor(() => {
      expect(screen.getByTestId('loan-plan-form')).toBeInTheDocument();
    });

    expect(screen.getByTestId('loan-mode')).toHaveTextContent('edit');
    expect(screen.getByTestId('loan-id')).toHaveTextContent('loan-1');
    expect(screen.getByTestId('loan-intent')).toHaveTextContent('prepay');

    fireEvent.click(screen.getByRole('button', { name: 'Add Account' }));
    expect(screen.getByTestId('loan-accounts-count')).toHaveTextContent('2');
  });

  it('handles error, retry, and non-Error fallback in EditLoanPage', async () => {
    mockParams = { id: 'loan-1' };
    mockedApi.loans.get.mockRejectedValueOnce(new Error('Error al cargar préstamo'));
    mockedApi.accounts.summary.mockResolvedValue({ accounts: [] });
    mockedApi.currencies.list.mockResolvedValue(null);

    render(<EditLoanPage />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Error al cargar préstamo');
    });
    expect(screen.getByRole('link', { name: 'Volver al préstamo' })).toHaveAttribute(
      'href',
      '/loans/loan-1',
    );

    mockedApi.loans.get.mockRejectedValueOnce('unknown');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'No se pudo cargar el préstamo para edición.',
      );
    });
  });

  it('shows not found state when EditLoanPage loads without loanId', () => {
    mockParams = {};
    render(<EditLoanPage />);

    expect(mockedApi.loans.get).not.toHaveBeenCalled();
  });

  it('shows missing loan fallback when EditLoanPage resolves null', async () => {
    mockParams = { id: 'loan-404' };
    mockedApi.loans.get.mockResolvedValue(null);
    mockedApi.accounts.summary.mockResolvedValue({ accounts: [] });
    mockedApi.currencies.list.mockResolvedValue(undefined);

    render(<EditLoanPage />);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Préstamo no encontrado.');
    });
  });
});

describe('Credit Card Sub-Route Wrapper Pages', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockParams = {};
    mockSearchParams = new URLSearchParams();
  });

  it('renders InstallmentPlanDetailPage and handles update/delete callbacks', async () => {
    mockParams = { id: 'card-1', planId: 'plan-1' };
    mockedApi.creditCards.get.mockResolvedValue(sampleCardDetail);
    mockedApi.accounts.summary.mockResolvedValue([sampleAccount]);

    render(<InstallmentPlanDetailPage />);

    await waitFor(() => {
      expect(screen.getByTestId('installment-workspace')).toBeInTheDocument();
    });

    expect(screen.getByTestId('plan-id')).toHaveTextContent('plan-1');
    expect(screen.getByTestId('accounts-count')).toHaveTextContent('1');

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Update' }));
    fireEvent.click(screen.getByRole('button', { name: 'Trigger Delete' }));
    expect(mockPush).toHaveBeenCalledWith('/credit-cards/card-1?tab=installments');
  });

  it('shows not found and error states in InstallmentPlanDetailPage', async () => {
    mockParams = { id: 'card-1', planId: 'missing-plan' };
    mockedApi.creditCards.get.mockResolvedValueOnce(sampleCardDetail);
    mockedApi.accounts.summary.mockResolvedValueOnce({ accounts: [] });

    const { unmount } = render(<InstallmentPlanDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Plan de cuotas no encontrado.')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Volver a Cuotas' })).toHaveAttribute(
      'href',
      '/credit-cards/card-1?tab=installments',
    );
    unmount();

    mockedApi.creditCards.get.mockRejectedValueOnce(new Error('Fallo al cargar'));
    render(<InstallmentPlanDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Fallo al cargar')).toBeInTheDocument();
    });
  });

  it('skips loading when InstallmentPlanDetailPage has no cardId', () => {
    mockParams = {};
    render(<InstallmentPlanDetailPage />);
    expect(mockedApi.creditCards.get).not.toHaveBeenCalled();
  });

  it('renders CreditCardStatementClosePage and handles navigation callbacks', async () => {
    mockParams = { id: 'card-1', period: '2026-03' };
    mockSearchParams = new URLSearchParams('openAdjust=true');
    mockedApi.creditCards.get.mockResolvedValue(sampleCardDetail);
    mockedApi.accounts.summary.mockResolvedValue([sampleAccount]);

    render(<CreditCardStatementClosePage />);

    await waitFor(() => {
      expect(screen.getByTestId('statement-workspace')).toBeInTheDocument();
    });

    expect(screen.getByTestId('statement-period')).toHaveTextContent('2026-03');
    expect(screen.getByTestId('statement-adjust')).toHaveTextContent('true');
    expect(screen.getByTestId('statement-accounts-count')).toHaveTextContent('1');

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Reload' }));
    await waitFor(() => {
      expect(mockedApi.creditCards.get).toHaveBeenCalledWith('card-1', '2026-04');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Exit To Card' }));
    expect(mockPush).toHaveBeenCalledWith('/credit-cards/card-1?period=2026-03');
  });

  it('shows error and fallback states in CreditCardStatementClosePage', async () => {
    mockParams = { id: 'card-1', period: '2026-03' };
    mockedApi.creditCards.get.mockRejectedValueOnce(new Error('Extracto inaccesible'));
    mockedApi.accounts.summary.mockResolvedValueOnce({ accounts: [] });

    const { unmount } = render(<CreditCardStatementClosePage />);

    await waitFor(() => {
      expect(screen.getByText('Extracto inaccesible')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: 'Volver a la tarjeta' })).toHaveAttribute(
      'href',
      '/credit-cards/card-1',
    );
    unmount();

    mockedApi.creditCards.get.mockResolvedValueOnce(null);
    mockedApi.accounts.summary.mockResolvedValueOnce({ accounts: [] });
    render(<CreditCardStatementClosePage />);

    await waitFor(() => {
      expect(screen.getByText('Resumen no encontrado.')).toBeInTheDocument();
    });
  });

  it('skips loading when CreditCardStatementClosePage lacks cardId or period', () => {
    mockParams = { id: 'card-1' };
    render(<CreditCardStatementClosePage />);
    expect(mockedApi.creditCards.get).not.toHaveBeenCalled();
  });

  it('renders NewInstallmentPlanPage with query prefill, submits, cancels, and handles error', async () => {
    mockParams = { id: 'card-1' };
    mockSearchParams = new URLSearchParams(
      'amount=300000&description=TV&date=2026-10-10&expenseAccountId=acc-exp&situation=NEW_PURCHASE',
    );
    mockedApi.creditCards.get.mockResolvedValue({
      card: {
        id: 'card-1',
        name: 'Visa Itaú',
        currencyCode: 'PYG',
        currencySymbol: '₲',
        decimalPlaces: 0,
        defaultClosingDay: 20,
        defaultDueDay: 5,
        activePeriod: '2026-11',
      },
      cycles: [{ period: '2026-11', derivedStatus: 'OPEN' }],
      installmentPlans: [],
    });
    mockedApi.accounts.summary.mockResolvedValue([sampleAccount]);
    mockedApi.creditCards.createInstallmentPlan.mockResolvedValueOnce({});

    render(<NewInstallmentPlanPage />);
    await waitFor(() => {
      expect(screen.getByTestId('installment-wizard-mock')).toBeInTheDocument();
    });
    expect(screen.getByTestId('wizard-mode')).toHaveTextContent('NEW_PURCHASE');
    expect(screen.getByTestId('wizard-desc')).toHaveTextContent('TV');
    expect(screen.getByTestId('wizard-amount')).toHaveTextContent('300000');

    fireEvent.click(screen.getByRole('button', { name: 'Wizard Cancel' }));
    expect(mockPush).toHaveBeenCalledWith('/credit-cards/card-1?tab=installments');

    fireEvent.click(screen.getByRole('button', { name: 'Wizard Confirm' }));
    await waitFor(() => {
      expect(mockedApi.creditCards.createInstallmentPlan).toHaveBeenCalledWith(
        'card-1',
        expect.objectContaining({ description: 'TV Cuotas', totalCapital: 300000 }),
      );
    });
    expect(mockPush).toHaveBeenCalledWith('/credit-cards/card-1?tab=installments');

    mockedApi.creditCards.createInstallmentPlan.mockRejectedValueOnce(new Error('Error plan'));
    fireEvent.click(screen.getByRole('button', { name: 'Wizard Confirm' }));
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Error plan');
    });
  });

  it('shows error state in NewInstallmentPlanPage when card fails to load', async () => {
    mockParams = { id: 'card-missing' };
    mockedApi.creditCards.get.mockRejectedValueOnce(new Error('Tarjeta no disponible'));
    mockedApi.accounts.summary.mockResolvedValueOnce([]);

    render(<NewInstallmentPlanPage />);
    await waitFor(() => {
      expect(screen.getByText('Tarjeta no disponible')).toBeInTheDocument();
    });
  });
});
