import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PeriodsPage from '../app/periods/page';
import IncomeStatementPage from '../app/reports/income-statement/page';
import { api } from '../services/api';

jest.mock('../services/api', () => ({
  api: {
    periods: {
      list: jest.fn(),
      ensure: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
    reports: {
      reconstructBalances: jest.fn(),
      incomeStatement: jest.fn(),
    },
  },
}));

const currentYear = new Date().getFullYear().toString();
const currentMonth = new Date().toISOString().substring(0, 7);

describe('PeriodsPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('renders empty state and ensures current period from CTA', async () => {
    (api.periods.list as jest.Mock).mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        id: 'p-cur',
        name: currentMonth,
        startDate: `${currentMonth}-01`,
        endDate: `${currentMonth}-28`,
        status: 'OPEN',
      },
    ]);
    (api.periods.ensure as jest.Mock).mockResolvedValueOnce({
      id: 'p-cur',
      name: currentMonth,
    });

    render(<PeriodsPage />);

    expect(screen.getByText(/Cargando períodos contables/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/No hay períodos contables inicializados/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Asegurar Período Actual/i }));

    await waitFor(() => {
      expect(api.periods.ensure).toHaveBeenCalledWith(currentMonth);
      expect(screen.getByText(/asegurado y disponible/i)).toBeInTheDocument();
      expect(screen.getByText(`Año ${currentYear}`)).toBeInTheDocument();
    });
  });

  test('groups periods by year, toggles accordions, and formats fallback names', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue([
      {
        id: 'p-1',
        name: `${currentYear}-01`,
        startDate: `${currentYear}-01-01`,
        endDate: `${currentYear}-01-31`,
        status: 'OPEN',
      },
      {
        id: 'p-2',
        name: `${currentYear}-02`,
        startDate: `${currentYear}-02-01`,
        endDate: `${currentYear}-02-28`,
        status: 'OPEN',
      },
      {
        id: 'p-old',
        name: '2024Especial',
        startDate: '',
        endDate: '2024-12-31',
        status: 'CLOSED',
      },
    ]);

    render(<PeriodsPage />);

    await waitFor(() => {
      expect(screen.getByText(`Año ${currentYear}`)).toBeInTheDocument();
    });

    expect(screen.getByText('2 meses')).toBeInTheDocument();
    expect(screen.getByText('1 mes')).toBeInTheDocument();
    expect(await screen.findByText(`Enero ${currentYear}`)).toBeInTheDocument();

    // Collapse current year
    fireEvent.click(screen.getByText(`Año ${currentYear}`));
    expect(screen.queryByText(`Enero ${currentYear}`)).not.toBeInTheDocument();

    // Expand older year with fallback label
    fireEvent.click(screen.getByText('Año 2024'));
    expect(screen.getByText('2024Especial')).toBeInTheDocument();
  });

  test('opens ensure modal, handles cancel, validation, success, and error', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue([
      {
        id: 'p-1',
        name: '2023-13',
        startDate: '2023-01-01',
        endDate: '2023-01-31',
        status: 'OPEN',
      },
    ]);
    (api.periods.ensure as jest.Mock)
      .mockResolvedValueOnce({ id: 'p-new', name: '2025-07' })
      .mockRejectedValueOnce(new Error('Ensure failed'));

    const { container } = render(<PeriodsPage />);

    await waitFor(() => {
      expect(screen.getByText('Año 2023')).toBeInTheDocument();
    });

    // Open and cancel
    fireEvent.click(screen.getByRole('button', { name: /^Asegurar Período$/i }));
    expect(screen.getByText('Asegurar Período Contable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Cancelar/i }));
    expect(screen.queryByText('Asegurar Período Contable')).not.toBeInTheDocument();

    // Open and submit empty month validation
    fireEvent.click(screen.getByRole('button', { name: /^Asegurar Período$/i }));
    const monthInput = container.querySelector('input[type="month"]') as HTMLInputElement;
    fireEvent.change(monthInput, { target: { value: '' } });
    fireEvent.submit(monthInput.closest('form') as HTMLFormElement);
    expect(screen.getByText('Debe seleccionar un mes válido.')).toBeInTheDocument();

    // Submit valid month (success)
    fireEvent.change(monthInput, { target: { value: '2025-07' } });
    fireEvent.submit(monthInput.closest('form') as HTMLFormElement);
    await waitFor(() => {
      expect(api.periods.ensure).toHaveBeenCalledWith('2025-07');
      expect(screen.getByText(/Julio 2025 asegurado y disponible/i)).toBeInTheDocument();
    });

    // Open and submit (API error)
    fireEvent.click(screen.getByRole('button', { name: /^Asegurar Período$/i }));
    const monthInput2 = container.querySelector('input[type="month"]') as HTMLInputElement;
    fireEvent.change(monthInput2, { target: { value: '2025-08' } });
    fireEvent.submit(monthInput2.closest('form') as HTMLFormElement);
    await waitFor(() => {
      expect(screen.getByText('Ensure failed')).toBeInTheDocument();
    });
  });

  test('handles load error and reconstruct balances cancel, success, and error', async () => {
    const confirmMock = jest.fn();
    const originalConfirm = Object.getOwnPropertyDescriptor(window, 'confirm');
    Object.defineProperty(window, 'confirm', {
      value: confirmMock,
      configurable: true,
      writable: true,
    });
    (api.periods.list as jest.Mock).mockRejectedValueOnce(new Error('Load periods error'));

    const { unmount } = render(<PeriodsPage />);
    await waitFor(() => {
      expect(screen.getByText('Load periods error')).toBeInTheDocument();
    });
    unmount();

    (api.periods.list as jest.Mock).mockResolvedValue([]);
    render(<PeriodsPage />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Reconstruir Saldos/i })).toBeInTheDocument();
    });

    // Cancel confirm
    confirmMock.mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: /Reconstruir Saldos/i }));
    expect(api.reports.reconstructBalances).not.toHaveBeenCalled();

    // Success
    confirmMock.mockReturnValueOnce(true);
    (api.reports.reconstructBalances as jest.Mock).mockResolvedValueOnce(undefined);
    fireEvent.click(screen.getByRole('button', { name: /Reconstruir Saldos/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/Saldos contables continuos reconstruidos con éxito/i),
      ).toBeInTheDocument();
    });

    // Error
    confirmMock.mockReturnValueOnce(true);
    (api.reports.reconstructBalances as jest.Mock).mockRejectedValueOnce(
      new Error('Reconstruct failed'),
    );
    fireEvent.click(screen.getByRole('button', { name: /Reconstruir Saldos/i }));
    await waitFor(() => {
      expect(screen.getByText('Reconstruct failed')).toBeInTheDocument();
    });

    if (originalConfirm) {
      Object.defineProperty(window, 'confirm', originalConfirm);
    } else {
      delete (window as { confirm?: unknown }).confirm;
    }
  });
});

describe('IncomeStatementPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('renders empty state when no periods exist', async () => {
    (api.periods.list as jest.Mock).mockResolvedValue([]);
    (api.currencies.list as jest.Mock).mockResolvedValue([]);

    render(<IncomeStatementPage />);

    expect(screen.getByText(/Cargando datos del reporte/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/No hay períodos contables registrados/i)).toBeInTheDocument();
    });
  });

  test('renders profit report, switches periods to loss/empty report, and calls window.print', async () => {
    const printSpy = jest.fn();
    const originalPrint = Object.getOwnPropertyDescriptor(window, 'print');
    Object.defineProperty(window, 'print', {
      value: printSpy,
      configurable: true,
      writable: true,
    });
    (api.periods.list as jest.Mock).mockResolvedValue([
      { id: 'p-1', name: currentMonth, status: 'OPEN' },
      { id: 'p-2', name: '2025-01', status: 'CLOSED' },
    ]);
    (api.currencies.list as jest.Mock).mockResolvedValue([
      { id: 'cur-1', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true },
    ]);
    (api.reports.incomeStatement as jest.Mock)
      .mockResolvedValueOnce({
        period: currentMonth,
        income: [{ accountId: 'i-1', name: 'Servicios', amount: 1000000 }],
        expenses: [{ accountId: 'e-1', name: 'Alquiler', amount: 400000 }],
        totalIncome: 1000000,
        totalExpenses: 400000,
        netProfit: 600000,
      })
      .mockResolvedValueOnce({
        period: '2025-01',
        income: [],
        expenses: [],
        totalIncome: 0,
        totalExpenses: 100000,
        netProfit: -100000,
      });

    render(<IncomeStatementPage />);

    await waitFor(() => {
      expect(screen.getByText(/Resultado Neto \(Utilidad\)/i)).toBeInTheDocument();
    });

    expect(screen.getByText('Servicios')).toBeInTheDocument();
    expect(screen.getByText('Alquiler')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Imprimir/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Switch period to loss/empty report
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'p-2' } });

    await waitFor(() => {
      expect(screen.getByText(/Resultado Neto \(Pérdida\)/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/No se registraron ingresos en este período/i)).toBeInTheDocument();
    expect(screen.getByText(/No se registraron gastos en este período/i)).toBeInTheDocument();

    if (originalPrint) {
      Object.defineProperty(window, 'print', originalPrint);
    } else {
      delete (window as { print?: unknown }).print;
    }
  });

  test('handles periods load error and report load error', async () => {
    (api.periods.list as jest.Mock).mockRejectedValueOnce(new Error('Periods failed'));
    (api.currencies.list as jest.Mock).mockResolvedValue([]);

    const { unmount } = render(<IncomeStatementPage />);
    await waitFor(() => {
      expect(screen.getByText('Periods failed')).toBeInTheDocument();
    });
    unmount();

    (api.periods.list as jest.Mock).mockResolvedValue([
      { id: 'p-future', name: '2099-12', status: 'OPEN' },
    ]);
    (api.currencies.list as jest.Mock).mockResolvedValue([]);
    (api.reports.incomeStatement as jest.Mock).mockRejectedValueOnce(new Error('Report failed'));

    render(<IncomeStatementPage />);
    await waitFor(() => {
      expect(screen.getByText('Report failed')).toBeInTheDocument();
    });
  });
});
