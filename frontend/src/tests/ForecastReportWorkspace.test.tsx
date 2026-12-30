import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ForecastReportWorkspace } from '../components/reports/ForecastReportWorkspace';
import { api } from '../services/api';
import { useIsMobile } from '../hooks/useMediaQuery';

jest.mock('../services/api', () => ({
  api: {
    currencies: {
      list: jest.fn(),
    },
    reports: {
      realVsProjectedCashFlow: jest.fn(),
      realVsProjectedIncomeStatement: jest.fn(),
    },
  },
}));

jest.mock('../hooks/useMediaQuery', () => ({
  useIsMobile: jest.fn(),
}));

jest.mock('../components/reports/ForecastMatrixGrid', () => ({
  ForecastMatrixGrid: ({
    type,
    months,
  }: {
    type: string;
    months: Array<{ periodName: string }>;
  }) => (
    <div data-testid="forecast-matrix-grid">
      {type}:{months.map((m) => m.periodName).join(',')}
    </div>
  ),
}));

jest.mock('../components/reports/ForecastMobileView', () => ({
  ForecastMobileView: ({ type, activePeriodName }: { type: string; activePeriodName: string }) => (
    <div data-testid="forecast-mobile-view">
      {type}:{activePeriodName}
    </div>
  ),
}));

const mockCurrencies = [{ id: 'cur-1', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true }];

const mockCashFlowResponse = {
  months: [
    {
      periodId: 'p-1',
      periodName: '2026-01',
      isReal: true,
      initialCash: 1000000,
      totalEntradas: 500000,
      totalSalidas: 200000,
      finalCash: 1300000,
    },
    {
      periodId: 'p-2',
      periodName: '2026-02',
      isReal: false,
      initialCash: 1300000,
      totalEntradas: 300000,
      totalSalidas: 400000,
      finalCash: 1200000,
    },
  ],
  accounts: [],
};

const mockIncomeResponse = {
  months: [
    {
      periodId: 'p-1',
      periodName: '2026-01',
      isReal: true,
      income: 800000,
      expense: 300000,
      netProfit: 500000,
    },
    {
      periodId: 'p-2',
      periodName: '2026-02',
      isReal: false,
      income: 400000,
      expense: 200000,
      netProfit: 200000,
    },
  ],
  accounts: [],
};

describe('ForecastReportWorkspace', () => {
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    (useIsMobile as jest.Mock).mockReturnValue(false);
    (api.currencies.list as jest.Mock).mockResolvedValue(mockCurrencies);
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  test('renders cash flow workspace, summary KPIs, view mode switching, and navigation', async () => {
    (api.reports.realVsProjectedCashFlow as jest.Mock).mockResolvedValue(mockCashFlowResponse);

    render(<ForecastReportWorkspace type="CASH_FLOW" />);

    expect(screen.getByText(/Generando caja proyectada/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('forecast-matrix-grid')).toBeInTheDocument();
    });

    expect(screen.getByText('Saldo Inicial')).toBeInTheDocument();
    expect(screen.getByText('Entradas Totales')).toBeInTheDocument();
    expect(screen.getByText('Salidas Totales')).toBeInTheDocument();
    expect(screen.getByText('Flujo Neto')).toBeInTheDocument();
    expect(screen.getByText('Saldo Final Proyectado')).toBeInTheDocument();
    expect(screen.getByText('Enero 2026 — Febrero 2026')).toBeInTheDocument();

    // Switch to Semestral (rolling 6 months)
    fireEvent.click(screen.getByRole('button', { name: 'Semestral' }));
    await waitFor(() => {
      expect(api.reports.realVsProjectedCashFlow).toHaveBeenLastCalledWith(
        expect.objectContaining({ months: 6, rolling: true }),
      );
    });

    // Switch to Anual (12 months, not rolling)
    fireEvent.click(screen.getByRole('button', { name: 'Anual' }));
    await waitFor(() => {
      expect(api.reports.realVsProjectedCashFlow).toHaveBeenLastCalledWith(
        expect.objectContaining({ months: 12, rolling: false }),
      );
    });

    // Navigate prev/next in annual mode
    fireEvent.click(screen.getByTitle('Anterior'));
    fireEvent.click(screen.getByTitle('Siguiente'));

    // Switch to Mensual (falls back to months[0] when currentYearMonth not present)
    fireEvent.click(screen.getByRole('button', { name: 'Mensual' }));
    await waitFor(() => {
      expect(screen.getByTestId('forecast-matrix-grid')).toHaveTextContent('CASH_FLOW:2026-01');
    });

    // Click Actual resets to current month
    fireEvent.click(screen.getByRole('button', { name: 'Actual' }));

    // Navigate prev/next across year boundary in four_months mode
    fireEvent.click(screen.getByRole('button', { name: 'Cuatrimestral' }));
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByTitle('Anterior'));
    }
    for (let i = 0; i < 4; i++) {
      fireEvent.click(screen.getByTitle('Siguiente'));
    }
  });

  test('renders negative cash flow summary and handles cash flow & currency API errors', async () => {
    (api.currencies.list as jest.Mock).mockRejectedValue(new Error('currency fail'));
    (api.reports.realVsProjectedCashFlow as jest.Mock)
      .mockResolvedValueOnce({
        months: [
          {
            periodId: 'p-1',
            periodName: '2026-01',
            isReal: true,
            initialCash: 100000,
            totalEntradas: 50000,
            totalSalidas: 250000,
            finalCash: -100000,
          },
        ],
        accounts: [],
      })
      .mockRejectedValueOnce(new Error('Cash flow error'));

    render(<ForecastReportWorkspace type="CASH_FLOW" />);

    await waitFor(() => {
      expect(screen.getByTestId('forecast-matrix-grid')).toBeInTheDocument();
    });

    expect(consoleErrorSpy).toHaveBeenCalled();

    // Trigger error on next fetch
    fireEvent.click(screen.getByRole('button', { name: 'Anual' }));

    await waitFor(() => {
      expect(screen.getByText('Cash flow error')).toBeInTheDocument();
    });
  });

  test('renders income statement workspace with positive profit, loss, and zero income', async () => {
    (api.reports.realVsProjectedIncomeStatement as jest.Mock)
      .mockResolvedValueOnce(mockIncomeResponse)
      .mockResolvedValueOnce({
        months: [
          {
            periodId: 'p-1',
            periodName: '2026-01',
            isReal: true,
            income: 0,
            expense: 200000,
            netProfit: -200000,
          },
        ],
        accounts: [],
      })
      .mockRejectedValueOnce(new Error('Income statement error'));

    render(<ForecastReportWorkspace type="INCOME_STATEMENT" />);

    expect(screen.getByText(/Generando resultados proyectados/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Margen Neto')).toBeInTheDocument();
    });
    expect(screen.getByText('58.3%')).toBeInTheDocument();

    // Loss & zero income
    fireEvent.click(screen.getByRole('button', { name: 'Anual' }));
    await waitFor(() => {
      expect(screen.getByText('0.0%')).toBeInTheDocument();
    });

    // Error state
    fireEvent.click(screen.getByRole('button', { name: 'Semestral' }));
    await waitFor(() => {
      expect(screen.getByText('Income statement error')).toBeInTheDocument();
    });
  });

  test('switches cleanly between mobile and desktop modes', async () => {
    (api.reports.realVsProjectedCashFlow as jest.Mock).mockResolvedValue({
      months: [],
      accounts: [],
    });
    (useIsMobile as jest.Mock).mockReturnValue(true);

    const { rerender } = render(<ForecastReportWorkspace type="CASH_FLOW" />);

    await waitFor(() => {
      expect(screen.getByTestId('forecast-mobile-view')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: 'Anual' })).not.toBeInTheDocument();
    expect(screen.queryByText('Saldo Inicial')).not.toBeInTheDocument();

    // Transition back to desktop
    (useIsMobile as jest.Mock).mockReturnValue(false);
    rerender(<ForecastReportWorkspace type="CASH_FLOW" />);

    await waitFor(() => {
      expect(screen.getByTestId('forecast-matrix-grid')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cuatrimestral' })).toBeInTheDocument();
    });
  });

  test('displays carried-forward initialCash, netFlow, and finalCash in annual view for future year 2030', async () => {
    const months2030 = [
      {
        periodId: 'p-2030-01',
        periodName: '2030-01',
        status: 'PLANNING',
        isReal: false,
        periodStatus: 'PROYECTADO',
        initialCash: 5000000,
        ingresosOperativos: 0,
        entradasActivoPasivo: 0,
        totalEntradas: 0,
        egresosOperativos: 0,
        salidasActivoPasivo: 0,
        totalSalidas: 0,
        netFlow: 0,
        finalCash: 5000000,
      },
      {
        periodId: 'p-2030-02',
        periodName: '2030-02',
        status: 'PLANNING',
        isReal: false,
        periodStatus: 'PROYECTADO',
        initialCash: 5000000,
        ingresosOperativos: 0,
        entradasActivoPasivo: 0,
        totalEntradas: 0,
        egresosOperativos: 0,
        salidasActivoPasivo: 0,
        totalSalidas: 0,
        netFlow: 0,
        finalCash: 5000000,
      },
      {
        periodId: 'p-2030-03',
        periodName: '2030-03',
        status: 'PLANNING',
        isReal: false,
        periodStatus: 'PROYECTADO',
        initialCash: 5000000,
        ingresosOperativos: 0,
        entradasActivoPasivo: 0,
        totalEntradas: 0,
        egresosOperativos: 1000000,
        salidasActivoPasivo: 0,
        totalSalidas: 1000000,
        netFlow: -1000000,
        finalCash: 4000000,
      },
    ];
    (api.reports.realVsProjectedCashFlow as jest.Mock).mockResolvedValue({
      months: months2030,
      accounts: [],
    });

    render(<ForecastReportWorkspace type="CASH_FLOW" />);

    await waitFor(() => {
      expect(screen.getByTestId('forecast-matrix-grid')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Anual' }));

    await waitFor(() => {
      expect(screen.getByText('Saldo Inicial')).toBeInTheDocument();
    });
    expect(screen.getByText(/5[.,\s]000[.,\s]000/)).toBeInTheDocument();
    expect(screen.getByText(/-\D{0,4}1[.,\s]000[.,\s]000/)).toBeInTheDocument();
    expect(screen.getByText(/4[.,\s]000[.,\s]000/)).toBeInTheDocument();
  });
});
