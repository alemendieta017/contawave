import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SettingsPage from '../app/settings/page';
import CurrencySettings from '../components/CurrencySettings';
import ThemeToggle from '../components/ThemeToggle';
import { api } from '../services/api';
import { useTheme } from '../lib/theme-context';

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

jest.mock('../lib/theme-context', () => ({
  useTheme: jest.fn(),
}));

jest.mock('../services/api', () => ({
  api: {
    currencies: {
      list: jest.fn(),
      updateRate: jest.fn(),
    },
    reports: {
      downloadExcel: jest.fn(),
    },
    backup: {
      export: jest.fn(),
      import: jest.fn(),
    },
  },
}));

jest.mock('../components/SecuritySettings', () => {
  return function MockSecuritySettings() {
    return <div data-testid="security-settings">Security</div>;
  };
});

jest.mock('../components/settings/DangerZoneSection', () => {
  return function MockDangerZoneSection({
    onSuccess,
    onError,
  }: {
    onSuccess?: (msg: string) => void;
    onError?: (msg: string) => void;
  }) {
    return (
      <div data-testid="danger-zone">
        <button type="button" onClick={() => onSuccess?.('Reset exitoso')}>
          Trigger Danger Success
        </button>
        <button type="button" onClick={() => onError?.('Reset fallido')}>
          Trigger Danger Error
        </button>
      </div>
    );
  };
});

describe('ThemeToggle', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('renders light mode and toggles theme on click', () => {
    const toggleTheme = jest.fn();
    (useTheme as jest.Mock).mockReturnValue({ theme: 'light', toggleTheme });

    render(<ThemeToggle />);

    const switchBtn = screen.getByRole('switch');
    expect(switchBtn).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(switchBtn);
    expect(toggleTheme).toHaveBeenCalledTimes(1);
  });

  test('renders dark mode accurately', () => {
    const toggleTheme = jest.fn();
    (useTheme as jest.Mock).mockReturnValue({ theme: 'dark', toggleTheme });

    render(<ThemeToggle />);

    const switchBtn = screen.getByRole('switch');
    expect(switchBtn).toHaveAttribute('aria-checked', 'true');
  });
});

describe('CurrencySettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('loads currencies, validates positive rate, updates rate, and handles update error', async () => {
    (api.currencies.list as jest.Mock).mockResolvedValue([
      { id: 'c-pyg', code: 'PYG', name: 'Guaraní', symbol: '₲', rateToBase: 1, isBase: true },
      { id: 'c-usd', code: 'USD', name: 'Dólar', symbol: '$', rateToBase: 7500, isBase: false },
    ]);
    (api.currencies.updateRate as jest.Mock)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('Rate API error'));

    render(<CurrencySettings />);

    await waitFor(() => {
      expect(screen.getByText('USD')).toBeInTheDocument();
    });

    expect(screen.getByText(/Moneda base: PYG/i)).toBeInTheDocument();

    const rateInput = screen.getByRole('spinbutton');
    expect(rateInput).toHaveValue(7500);

    // Invalid rate
    fireEvent.change(rateInput, { target: { value: '0' } });
    fireEvent.click(screen.getByTitle('Guardar tasa'));
    expect(screen.getByText('La tasa de cambio debe ser un número positivo.')).toBeInTheDocument();
    expect(api.currencies.updateRate).not.toHaveBeenCalled();

    // Valid update
    fireEvent.change(rateInput, { target: { value: '7600' } });
    fireEvent.click(screen.getByTitle('Guardar tasa'));
    await waitFor(() => {
      expect(api.currencies.updateRate).toHaveBeenCalledWith('c-usd', 7600);
      expect(screen.getByText('Tasa de cambio actualizada con éxito.')).toBeInTheDocument();
    });

    // API error on update
    fireEvent.change(rateInput, { target: { value: '7700' } });
    fireEvent.click(screen.getByTitle('Guardar tasa'));
    await waitFor(() => {
      expect(screen.getByText('Rate API error')).toBeInTheDocument();
    });
  });

  test('renders empty foreign currencies state and handles load error', async () => {
    (api.currencies.list as jest.Mock).mockResolvedValueOnce([]);
    const { unmount } = render(<CurrencySettings />);

    await waitFor(() => {
      expect(screen.getByText(/No hay monedas extranjeras configuradas/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Moneda base: Guaraní PYG/i)).toBeInTheDocument();
    unmount();

    (api.currencies.list as jest.Mock).mockRejectedValueOnce(new Error('fail'));
    render(<CurrencySettings />);
    await waitFor(() => {
      expect(screen.getByText('Error al cargar divisas.')).toBeInTheDocument();
    });
  });
});

describe('SettingsPage', () => {
  const originalCreateObjectURL = window.URL.createObjectURL;
  const originalRevokeObjectURL = window.URL.revokeObjectURL;

  beforeEach(() => {
    jest.clearAllMocks();
    (useTheme as jest.Mock).mockReturnValue({ theme: 'light', toggleTheme: jest.fn() });
    (api.currencies.list as jest.Mock).mockResolvedValue([]);
    window.URL.createObjectURL = jest.fn(() => 'blob:mock-url');
    window.URL.revokeObjectURL = jest.fn();
  });

  afterEach(() => {
    window.URL.createObjectURL = originalCreateObjectURL;
    window.URL.revokeObjectURL = originalRevokeObjectURL;
  });

  test('exports Excel report and handles export error', async () => {
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    (api.reports.downloadExcel as jest.Mock)
      .mockResolvedValueOnce(new Blob(['excel']))
      .mockRejectedValueOnce(new Error('Excel error'));

    render(<SettingsPage />);

    expect(screen.getByText('Ajustes del Sistema')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Administrar Períodos/i })).toHaveAttribute(
      'href',
      '/periods',
    );

    fireEvent.click(screen.getByRole('button', { name: /Descargar Planilla/i }));
    await waitFor(() => {
      expect(screen.getByText('Reporte Excel descargado con éxito.')).toBeInTheDocument();
    });
    expect(window.URL.createObjectURL).toHaveBeenCalled();
    expect(window.URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');

    fireEvent.click(screen.getByRole('button', { name: /Descargar Planilla/i }));
    await waitFor(() => {
      expect(screen.getByText('Excel error')).toBeInTheDocument();
    });

    clickSpy.mockRestore();
  });

  test('exports JSON backup and handles export error', async () => {
    const clickSpy = jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    (api.backup.export as jest.Mock)
      .mockResolvedValueOnce({ version: 1, accounts: [] })
      .mockRejectedValueOnce(new Error('Backup export error'));

    render(<SettingsPage />);

    fireEvent.click(screen.getByRole('button', { name: /^Exportar$/i }));
    await waitFor(() => {
      expect(screen.getByText('Copia de seguridad exportada con éxito.')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Exportar$/i }));
    await waitFor(() => {
      expect(screen.getByText('Backup export error')).toBeInTheDocument();
    });

    clickSpy.mockRestore();
  });

  test('imports valid JSON backup, ignores empty file list, and handles invalid JSON error', async () => {
    (api.backup.import as jest.Mock).mockResolvedValueOnce(undefined);

    const { container } = render(<SettingsPage />);
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;

    // Empty file list
    fireEvent.change(fileInput, { target: { files: [] } });
    expect(api.backup.import).not.toHaveBeenCalled();

    // Valid JSON file
    const validFile = new File([JSON.stringify({ version: 1 })], 'backup.json', {
      type: 'application/json',
    });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    await waitFor(() => {
      expect(api.backup.import).toHaveBeenCalledWith({ version: 1 });
      expect(screen.getByText('Copia de seguridad restaurada con éxito.')).toBeInTheDocument();
    });

    // Invalid JSON file
    const badFile = new File(['{not-json'], 'bad.json', { type: 'application/json' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    await waitFor(() => {
      expect(screen.getByText(/JSON/i)).toBeInTheDocument();
    });
  });

  test('forwards DangerZoneSection success and error callbacks', () => {
    render(<SettingsPage />);

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Danger Success' }));
    expect(screen.getByText('Reset exitoso')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trigger Danger Error' }));
    expect(screen.getByText('Reset fallido')).toBeInTheDocument();
  });
});
