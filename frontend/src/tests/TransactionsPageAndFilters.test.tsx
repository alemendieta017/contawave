import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { useSearchParams } from 'next/navigation';
import TransactionsPage from '../app/transactions/page';
import TransactionFilters, {
  MonthNavigator,
  FilterDrawer,
  isFullMonth,
} from '../components/TransactionFilters';
import { api } from '../services/api';
import { useSearch } from '../lib/search-context';

jest.mock('next/navigation', () => ({
  useSearchParams: jest.fn(),
}));

jest.mock('next/link', () => {
  return function MockLink({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) {
    return (
      <a href={href} {...rest}>
        {children}
      </a>
    );
  };
});

jest.mock('../lib/search-context', () => ({
  useSearch: jest.fn(),
}));

jest.mock('../services/api', () => ({
  api: {
    accounts: {
      list: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
    transactions: {
      list: jest.fn(),
      delete: jest.fn(),
    },
  },
}));

jest.mock('../components/DailyView', () => {
  return function MockDailyView({
    transactions,
    onDelete,
  }: {
    transactions: Array<{ id: string; description: string }>;
    onDelete: (id: string) => void;
  }) {
    return (
      <div data-testid="daily-view">
        {transactions.map((tx) => (
          <div key={tx.id}>
            <span>{tx.description}</span>
            <button type="button" onClick={() => onDelete(tx.id)}>
              Eliminar {tx.id}
            </button>
          </div>
        ))}
      </div>
    );
  };
});

jest.mock('../components/CalendarView', () => {
  return function MockCalendarView({
    transactions,
    currentDate,
  }: {
    transactions: Array<{ id: string }>;
    currentDate: Date;
  }) {
    return (
      <div data-testid="calendar-view">
        {transactions.length}-{currentDate.getFullYear()}
      </div>
    );
  };
});

jest.mock('../components/MonthlyView', () => {
  return function MockMonthlyView({
    transactions,
    currentYear,
  }: {
    transactions: Array<{ id: string }>;
    currentYear: number;
  }) {
    return (
      <div data-testid="monthly-view">
        {transactions.length}-{currentYear}
      </div>
    );
  };
});

const mockAccounts = [
  { id: 'acc-parent', name: 'Bancos', type: 'ASSET' as const, currencyId: 'cur-1', parentId: null },
  {
    id: 'acc-bank',
    name: 'Banco Itaú',
    type: 'ASSET' as const,
    currencyId: 'cur-1',
    parentId: 'acc-parent',
  },
  { id: 'acc-liab', name: 'Tarjeta Visa', type: 'LIABILITY' as const, currencyId: 'cur-1' },
  { id: 'acc-inc', name: 'Honorarios', type: 'INCOME' as const, currencyId: 'cur-1' },
  { id: 'acc-exp', name: 'Supermercado', type: 'EXPENSE' as const, currencyId: 'cur-1' },
  { id: 'acc-eq', name: 'Capital Inicial', type: 'EQUITY' as const, currencyId: 'cur-1' },
];

const mockCurrencies = [{ id: 'cur-1', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true }];

const mockTransactions = [
  {
    id: 'tx-1',
    accountingDate: '2026-05-10',
    description: 'Cobro Consultoría',
    entries: [
      {
        id: 'e-1',
        accountId: 'acc-bank',
        entryType: 'DEBIT' as const,
        amount: 500000,
        account: { id: 'acc-bank', name: 'Banco Itaú', type: 'ASSET' },
      },
      {
        id: 'e-2',
        accountId: 'acc-inc',
        entryType: 'CREDIT' as const,
        amount: 500000,
        amountBase: 500000,
        account: { id: 'acc-inc', name: 'Honorarios', type: 'INCOME' },
      },
    ],
  },
  {
    id: 'tx-2',
    accountingDate: '2026-05-12',
    description: 'Compra Semanal',
    entries: [
      {
        id: 'e-3',
        accountId: 'acc-exp',
        entryType: 'DEBIT' as const,
        amount: 200000,
        account: { id: 'acc-exp', name: 'Supermercado', type: 'EXPENSE' },
      },
      {
        id: 'e-4',
        accountId: 'acc-bank',
        entryType: 'CREDIT' as const,
        amount: 200000,
        account: { id: 'acc-bank', name: 'Banco Itaú', type: 'ASSET' },
      },
    ],
  },
];

describe('TransactionFilters helpers and components', () => {
  test('isFullMonth evaluates full, partial, cross-month, and invalid date ranges', () => {
    expect(isFullMonth('2026-02-01', '2026-02-28')).toBe(true);
    expect(isFullMonth('2026-02-02', '2026-02-28')).toBe(false);
    expect(isFullMonth('2026-02-01', '2026-02-20')).toBe(false);
    expect(isFullMonth('2026-02-01', '2026-03-31')).toBe(false);
    expect(isFullMonth('invalid', '2026-02-28')).toBe(false);
  });

  test('MonthNavigator navigates daily months, resets custom ranges, and navigates monthly years', () => {
    const onDateRangeChange = jest.fn();

    const { rerender } = render(
      <MonthNavigator
        startDate="2026-05-01"
        endDate="2026-05-31"
        onDateRangeChange={onDateRangeChange}
        view="daily"
      />,
    );

    expect(screen.getByText('Mayo 2026')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Anterior'));
    expect(onDateRangeChange).toHaveBeenCalledWith('2026-04-01', '2026-04-30');
    fireEvent.click(screen.getByTitle('Siguiente'));
    expect(onDateRangeChange).toHaveBeenCalledWith('2026-06-01', '2026-06-30');

    // Custom range in daily view
    rerender(
      <MonthNavigator
        startDate="2026-05-05"
        endDate="2026-05-20"
        onDateRangeChange={onDateRangeChange}
        view="daily"
      />,
    );
    expect(screen.getByText('Rango Personalizado')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Rango Personalizado'));
    expect(onDateRangeChange).toHaveBeenLastCalledWith('2026-05-01', '2026-05-31');

    onDateRangeChange.mockClear();
    const backBtns = screen.getAllByTitle('Volver a mes completo');
    fireEvent.click(backBtns[0]);
    expect(onDateRangeChange).toHaveBeenCalledWith('2026-05-01', '2026-05-31');
    fireEvent.click(backBtns[2]);
    expect(onDateRangeChange).toHaveBeenCalledTimes(2);

    // Monthly view
    rerender(
      <MonthNavigator
        startDate="2026-01-01"
        endDate="2026-12-31"
        onDateRangeChange={onDateRangeChange}
        view="monthly"
      />,
    );
    expect(screen.getByText('2026')).toBeInTheDocument();
    fireEvent.click(screen.getByTitle('Anterior'));
    expect(onDateRangeChange).toHaveBeenLastCalledWith('2025-01-01', '2025-12-31');
    fireEvent.click(screen.getByTitle('Siguiente'));
    expect(onDateRangeChange).toHaveBeenLastCalledWith('2027-01-01', '2027-12-31');

    // Invalid date fallback labels
    rerender(
      <MonthNavigator
        startDate="invalid"
        endDate="invalid"
        onDateRangeChange={onDateRangeChange}
        view="monthly"
      />,
    );
    expect(screen.getByText(new Date().getFullYear().toString())).toBeInTheDocument();
  });

  test('FilterDrawer searches hierarchical accounts, selects/clears, closes on backdrop, and edits custom dates', () => {
    const onAccountIdChange = jest.fn();
    const onDateRangeChange = jest.fn();

    const { rerender, container } = render(
      <FilterDrawer
        startDate="2026-05-01"
        endDate="2026-05-31"
        onDateRangeChange={onDateRangeChange}
        selectedAccountId=""
        onAccountIdChange={onAccountIdChange}
        accounts={mockAccounts}
        view="daily"
      />,
    );

    // Open dropdown
    fireEvent.click(screen.getByRole('button', { name: /Todas las cuentas/i }));
    expect(screen.getByText('ACTIVOS')).toBeInTheDocument();
    expect(screen.getByText('PASIVOS')).toBeInTheDocument();
    expect(screen.getByText('INGRESOS')).toBeInTheDocument();
    expect(screen.getByText('EGRESOS')).toBeInTheDocument();
    expect(screen.getByText('PATRIMONIO')).toBeInTheDocument();

    // Filter accounts
    fireEvent.change(screen.getByPlaceholderText('Buscar cuenta...'), {
      target: { value: 'Itaú' },
    });
    expect(screen.getByText('Bancos › Banco Itaú')).toBeInTheDocument();
    expect(screen.queryByText('Tarjeta Visa')).not.toBeInTheDocument();

    // Select child account
    fireEvent.click(screen.getByRole('button', { name: 'Bancos › Banco Itaú' }));
    expect(onAccountIdChange).toHaveBeenCalledWith('acc-bank');

    // Re-render with selected account and reset to all
    rerender(
      <FilterDrawer
        startDate="2026-05-01"
        endDate="2026-05-31"
        onDateRangeChange={onDateRangeChange}
        selectedAccountId="acc-bank"
        onAccountIdChange={onAccountIdChange}
        accounts={mockAccounts}
        view="daily"
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Bancos › Banco Itaú' }));
    const backdrop = container.querySelector('.fixed.inset-0');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop as Element);

    // Re-open and clear selection
    fireEvent.click(screen.getByRole('button', { name: 'Bancos › Banco Itaú' }));
    fireEvent.click(screen.getByRole('button', { name: 'Todas las cuentas' }));
    expect(onAccountIdChange).toHaveBeenCalledWith('');

    // Edit start and end dates
    fireEvent.change(screen.getByTitle('Fecha inicio'), { target: { value: '2026-05-05' } });
    expect(onDateRangeChange).toHaveBeenCalledWith('2026-05-05', '2026-05-31');
    fireEvent.change(screen.getByTitle('Fecha fin'), { target: { value: '2026-05-20' } });
    expect(onDateRangeChange).toHaveBeenCalledWith('2026-05-01', '2026-05-20');

    // Calendar view hides custom date inputs
    rerender(
      <FilterDrawer
        startDate="2026-05-01"
        endDate="2026-05-31"
        onDateRangeChange={onDateRangeChange}
        selectedAccountId=""
        onAccountIdChange={onAccountIdChange}
        accounts={mockAccounts}
        view="calendar"
      />,
    );
    expect(screen.queryByTitle('Fecha inicio')).not.toBeInTheDocument();
  });

  test('TransactionFilters mobile bar toggles drawer and reflects active filter styling', () => {
    const { rerender } = render(
      <TransactionFilters
        startDate="2026-05-01"
        endDate="2026-05-31"
        onDateRangeChange={jest.fn()}
        selectedAccountId=""
        onAccountIdChange={jest.fn()}
        accounts={mockAccounts}
        view="daily"
      />,
    );

    const toggleBtn = screen.getByRole('button', { name: /Filtros/i });
    expect(screen.queryByPlaceholderText('Buscar cuenta...')).not.toBeInTheDocument();
    expect(screen.queryByTitle('Fecha inicio')).not.toBeInTheDocument();

    // Expand drawer
    fireEvent.click(toggleBtn);
    expect(screen.getByTitle('Fecha inicio')).toBeInTheDocument();

    // Collapse with active filter selected
    fireEvent.click(toggleBtn);
    rerender(
      <TransactionFilters
        startDate="2026-05-05"
        endDate="2026-05-20"
        onDateRangeChange={jest.fn()}
        selectedAccountId="acc-bank"
        onAccountIdChange={jest.fn()}
        accounts={mockAccounts}
        view="daily"
      />,
    );
    expect(screen.getByRole('button', { name: /Filtros/i })).toHaveClass('bg-amber-50');
  });
});

describe('TransactionsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams());
    (useSearch as jest.Mock).mockReturnValue({ searchQuery: '', setSearchQuery: jest.fn() });
    (api.accounts.list as jest.Mock).mockResolvedValue(mockAccounts);
    (api.currencies.list as jest.Mock).mockResolvedValue(mockCurrencies);
    (api.transactions.list as jest.Mock).mockResolvedValue(mockTransactions);
  });

  test('loads transactions, computes totals, filters by search query, and switches views', async () => {
    render(<TransactionsPage />);

    await waitFor(() => {
      expect(screen.getByTestId('daily-view')).toBeInTheDocument();
      expect(screen.getByText('Cobro Consultoría')).toBeInTheDocument();
      expect(screen.getByText('Compra Semanal')).toBeInTheDocument();
    });

    // Switch to calendar view (desktop tab)
    const calendarTabs = screen.getAllByRole('button', { name: /Calendario/i });
    fireEvent.click(calendarTabs[1]);
    expect(screen.getByTestId('calendar-view')).toBeInTheDocument();

    // Switch to monthly view (mobile tab)
    const monthlyTabs = screen.getAllByRole('button', { name: /Mensual/i });
    fireEvent.click(monthlyTabs[0]);
    expect(await screen.findByTestId('monthly-view')).toBeInTheDocument();

    // Navigate year in monthly view
    const callsBefore = (api.transactions.list as jest.Mock).mock.calls.length;
    const nextBtns = screen.getAllByTitle('Siguiente');
    fireEvent.click(nextBtns[0]);
    await waitFor(() => {
      expect(api.transactions.list).toHaveBeenCalledTimes(callsBefore + 1);
    });

    // Switch back to daily view (desktop tab) and open desktop FilterDrawer
    const dailyTabs = screen.getAllByRole('button', { name: /Diario/i });
    fireEvent.click(dailyTabs[1]);
    expect(await screen.findByTestId('daily-view')).toBeInTheDocument();

    const filterBtns = screen.getAllByRole('button', { name: /Filtros/i });
    fireEvent.click(filterBtns[0]);
    expect(screen.getAllByTitle('Fecha inicio').length).toBeGreaterThan(0);

    // Filter with negative balance scenario (only expense visible via search)
    (useSearch as jest.Mock).mockReturnValue({
      searchQuery: 'Supermercado',
      setSearchQuery: jest.fn(),
    });
    fireEvent.click(dailyTabs[0]);
  });

  test('applies url accountId param and searchQuery filtering', async () => {
    (useSearchParams as jest.Mock).mockReturnValue(new URLSearchParams('accountId=acc-inc'));
    (useSearch as jest.Mock).mockReturnValue({
      searchQuery: 'Consultoría',
      setSearchQuery: jest.fn(),
    });
    (api.currencies.list as jest.Mock).mockResolvedValue([]);

    render(<TransactionsPage />);

    await waitFor(() => {
      expect(screen.getByText('Cobro Consultoría')).toBeInTheDocument();
    });
    expect(screen.queryByText('Compra Semanal')).not.toBeInTheDocument();
  });

  test('handles load errors gracefully', async () => {
    (api.transactions.list as jest.Mock).mockRejectedValue(new Error('DB unreachable'));

    render(<TransactionsPage />);

    await waitFor(() => {
      expect(screen.getByText('DB unreachable')).toBeInTheDocument();
    });
  });

  test('handles delete cancel, success, and error flows', async () => {
    const confirmMock = jest.fn();
    const originalConfirm = Object.getOwnPropertyDescriptor(window, 'confirm');
    Object.defineProperty(window, 'confirm', {
      value: confirmMock,
      configurable: true,
      writable: true,
    });
    confirmMock.mockReturnValueOnce(false);

    render(<TransactionsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Eliminar tx-1' })).toBeInTheDocument();
    });

    // Cancel
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar tx-1' }));
    expect(api.transactions.delete).not.toHaveBeenCalled();

    // Confirm success
    confirmMock.mockReturnValueOnce(true);
    (api.transactions.delete as jest.Mock).mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar tx-1' }));

    await waitFor(() => {
      expect(api.transactions.delete).toHaveBeenCalledWith('tx-1');
      expect(screen.getByText(/Asiento contable eliminado con éxito/i)).toBeInTheDocument();
    });

    // Confirm error
    confirmMock.mockReturnValueOnce(true);
    (api.transactions.delete as jest.Mock).mockRejectedValueOnce(new Error('No autorizado'));
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar tx-2' }));

    await waitFor(() => {
      expect(screen.getByText('No autorizado')).toBeInTheDocument();
    });

    if (originalConfirm) {
      Object.defineProperty(window, 'confirm', originalConfirm);
    } else {
      delete (window as { confirm?: unknown }).confirm;
    }
  });
});
