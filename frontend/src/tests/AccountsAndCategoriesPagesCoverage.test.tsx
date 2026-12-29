import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { AccountStatus } from '@sistema-contable/shared';
import AccountsPage from '../app/accounts/page';
import CategoriesPage from '../app/categories/page';
import { api } from '../services/api';
import { useSearch } from '../lib/search-context';
import type { AccountSummary } from '../components/AccountsList';

const mockPush = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  usePathname: () => '/accounts',
}));

jest.mock('../lib/search-context', () => ({
  useSearch: jest.fn(),
}));

jest.mock('../services/api', () => ({
  api: {
    accounts: {
      summary: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
    creditCards: {
      get: jest.fn(),
    },
  },
}));

jest.mock('../components/AccountsList', () => ({
  __esModule: true,
  default: (props: {
    accounts: AccountSummary[];
    onDelete: (id: string) => void;
    onToggleCashOrBank?: (id: string, val: boolean) => void;
    onReactivate: (id: string) => void;
    onDeactivate: (id: string) => void;
    onAccountClick: (acc: AccountSummary) => void;
    onEdit: (acc: AccountSummary) => void;
    onAdjustBalance?: (acc: AccountSummary) => void;
    onEditCreditCardBalance?: (acc: AccountSummary) => void;
    onAddSubaccount: (acc: AccountSummary) => void;
  }) => (
    <div data-testid="mock-accounts-list">
      {props.accounts.map((acc) => (
        <div key={acc.id} data-testid={`row-${acc.id}`}>
          <span>{acc.name}</span>
          <button type="button" onClick={() => props.onAccountClick(acc)}>
            click-{acc.id}
          </button>
          <button type="button" onClick={() => props.onEdit(acc)}>
            edit-{acc.id}
          </button>
          <button type="button" onClick={() => props.onAddSubaccount(acc)}>
            sub-{acc.id}
          </button>
          <button type="button" onClick={() => props.onDelete(acc.id)}>
            del-{acc.id}
          </button>
          <button type="button" onClick={() => props.onReactivate(acc.id)}>
            react-{acc.id}
          </button>
          <button type="button" onClick={() => props.onDeactivate(acc.id)}>
            deact-{acc.id}
          </button>
          {props.onToggleCashOrBank && (
            <button
              type="button"
              onClick={() => props.onToggleCashOrBank?.(acc.id, !acc.isCashOrBank)}
            >
              toggle-{acc.id}
            </button>
          )}
          {props.onAdjustBalance && (
            <button type="button" onClick={() => props.onAdjustBalance?.(acc)}>
              adjust-{acc.id}
            </button>
          )}
          {props.onEditCreditCardBalance && acc.linkedCreditCardId && (
            <button type="button" onClick={() => props.onEditCreditCardBalance?.(acc)}>
              editcc-{acc.id}
            </button>
          )}
        </div>
      ))}
    </div>
  ),
}));

jest.mock('../components/AccountModal', () => ({
  __esModule: true,
  default: (props: { onClose: () => void; onSuccess: () => void; scope?: string }) => (
    <div data-testid="mock-account-modal">
      <span>scope:{props.scope}</span>
      <button type="button" onClick={props.onSuccess}>
        modal-success
      </button>
      <button type="button" onClick={props.onClose}>
        modal-close
      </button>
    </div>
  ),
}));

jest.mock('../components/AdjustBalanceModal', () => ({
  __esModule: true,
  default: (props: { isOpen: boolean; onClose: () => void; onSuccess: () => void }) =>
    props.isOpen ? (
      <div data-testid="mock-adjust-modal">
        <button type="button" onClick={props.onSuccess}>
          adjust-success
        </button>
        <button type="button" onClick={props.onClose}>
          adjust-close
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/credit-cards/EditCreditCardModal', () => ({
  EditCreditCardModal: (props: {
    isOpen: boolean;
    onClose: () => void;
    onAccountsChanged: () => void;
    onUpdated: () => void;
    onDeleted: () => void;
  }) =>
    props.isOpen ? (
      <div data-testid="mock-edit-cc-modal">
        <button type="button" onClick={props.onAccountsChanged}>
          cc-accounts-changed
        </button>
        <button type="button" onClick={props.onUpdated}>
          cc-updated
        </button>
        <button type="button" onClick={props.onDeleted}>
          cc-deleted
        </button>
        <button type="button" onClick={props.onClose}>
          cc-close
        </button>
      </div>
    ) : null,
}));

const baseCurrency = { id: 'c1', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true };

const sampleAccounts: AccountSummary[] = [
  {
    id: 'acc-1',
    name: 'Banco Itaú',
    type: 'ASSET',
    status: 'ACTIVE',
    balance: 5000000,
    isCashOrBank: true,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'acc-cc',
    name: 'Visa Oro',
    type: 'LIABILITY',
    status: 'ACTIVE',
    balance: 1000000,
    linkedCreditCardId: 'cc-1',
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'acc-inact',
    name: 'Cuenta Antigua',
    type: 'ASSET',
    status: 'INACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'cat-inc',
    name: 'Salario',
    type: 'INCOME',
    status: 'ACTIVE',
    balance: 8000000,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'cat-exp',
    name: 'Supermercado',
    type: 'EXPENSE',
    status: 'ACTIVE',
    balance: 1200000,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'cat-inact',
    name: 'Rubro Viejo',
    type: 'EXPENSE',
    status: 'INACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
];

describe('AccountsPage coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSearch as jest.Mock).mockReturnValue({ searchQuery: '' });
    (api.currencies.list as jest.Mock).mockResolvedValue([baseCurrency]);
    (api.accounts.summary as jest.Mock).mockResolvedValue({
      netWorth: 4000000,
      totalAssets: 5000000,
      totalLiabilities: 1000000,
      accounts: sampleAccounts,
    });
    (api.accounts.update as jest.Mock).mockResolvedValue({});
    (api.accounts.delete as jest.Mock).mockResolvedValue({});
    (api.creditCards.get as jest.Mock).mockResolvedValue({
      card: { id: 'cc-1', name: 'Visa Oro' },
      cycles: [{ id: 'cyc-1', derivedStatus: 'OPEN' }],
    });
    window.confirm = jest.fn().mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('covers load error and empty states (no accounts & search no-match)', async () => {
    (api.accounts.summary as jest.Mock).mockRejectedValueOnce(new Error('Summary fail'));
    const { unmount } = render(<AccountsPage />);
    await waitFor(() => {
      expect(screen.getByText('Summary fail')).toBeInTheDocument();
    });
    unmount();

    (api.accounts.summary as jest.Mock).mockResolvedValueOnce({
      netWorth: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      accounts: [],
    });
    const r2 = render(<AccountsPage />);
    await waitFor(() => {
      expect(screen.getByText('Aún no tienes cuentas creadas')).toBeInTheDocument();
    });
    r2.unmount();

    (useSearch as jest.Mock).mockReturnValue({ searchQuery: 'NoExisteXYZ' });
    (api.accounts.summary as jest.Mock).mockResolvedValueOnce({
      netWorth: 0,
      totalAssets: 0,
      totalLiabilities: 0,
      accounts: sampleAccounts,
    });
    render(<AccountsPage />);
    await waitFor(() => {
      expect(screen.getByText(/No encontramos cuentas que coincidan/i)).toBeInTheDocument();
    });
  });

  test('covers inactive toggle, reactivate/deactivate, delete protected/error, toggleCashOrBank, modals, and credit card edit', async () => {
    render(<AccountsPage />);

    await waitFor(() => {
      expect(screen.getByText('Banco Itaú')).toBeInTheDocument();
    });

    // Show inactive toggle
    expect(screen.queryByText('Cuenta Antigua')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Inactivas \(1\)/i }));
    expect(screen.getByText('Cuenta Antigua')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ocultar inactivas/i }));
    expect(screen.queryByText('Cuenta Antigua')).not.toBeInTheDocument();

    // Navigation click
    fireEvent.click(screen.getByRole('button', { name: 'click-acc-1' }));
    expect(mockPush).toHaveBeenCalledWith('/transactions?accountId=acc-1');

    // Reactivate & Deactivate error + success
    (api.accounts.update as jest.Mock).mockRejectedValueOnce(new Error('React fail'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'react-acc-1' }));
    });
    expect(screen.getByText('React fail')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'react-acc-1' }));
    });
    expect(api.accounts.update).toHaveBeenCalledWith('acc-1', { status: AccountStatus.ACTIVE });

    (api.accounts.update as jest.Mock).mockRejectedValueOnce(new Error('Deact fail'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'deact-acc-1' }));
    });
    expect(screen.getByText('Deact fail')).toBeInTheDocument();

    // Toggle cash or bank error + success
    (api.accounts.update as jest.Mock).mockRejectedValueOnce(new Error('Toggle fail'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'toggle-acc-1' }));
    });
    expect(screen.getByText('Toggle fail')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'toggle-acc-1' }));
    });

    // Delete account: cancel, protected 400 -> deactivate button, generic error, success
    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'del-acc-1' }));
    expect(api.accounts.delete).not.toHaveBeenCalled();

    (api.accounts.delete as jest.Mock).mockRejectedValueOnce({
      status: 400,
      message: 'has movimientos',
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'del-acc-1' }));
    });
    expect(screen.getByRole('button', { name: 'Desactivar cuenta' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Desactivar cuenta' }));
    });
    expect(api.accounts.update).toHaveBeenCalledWith('acc-1', { status: AccountStatus.INACTIVE });

    (api.accounts.delete as jest.Mock).mockRejectedValueOnce({
      status: 500,
      message: 'Server boom',
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'del-acc-1' }));
    });
    expect(screen.getByText('Server boom')).toBeInTheDocument();

    // Open New/Edit/Subaccount modal
    fireEvent.click(screen.getByRole('button', { name: 'edit-acc-1' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'modal-success' }));
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'modal-close' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'modal-close' }));

    fireEvent.click(screen.getByRole('button', { name: 'sub-acc-1' }));
    fireEvent.click(screen.getByRole('button', { name: 'modal-close' }));

    // Adjust balance modal
    fireEvent.click(screen.getByRole('button', { name: 'adjust-acc-1' }));
    expect(screen.getByTestId('mock-adjust-modal')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'adjust-success' }));
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'adjust-close' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'adjust-close' }));

    // Edit credit card modal: error then success + callbacks
    (api.creditCards.get as jest.Mock).mockRejectedValueOnce(new Error('CC load err'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'editcc-acc-cc' }));
    });
    expect(screen.getByText('CC load err')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'editcc-acc-cc' }));
    });
    expect(screen.getByTestId('mock-edit-cc-modal')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'cc-accounts-changed' }));
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'cc-updated' })).toBeInTheDocument();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'cc-updated' }));
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'editcc-acc-cc' })).toBeInTheDocument();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'editcc-acc-cc' }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'cc-deleted' }));
    });
  });
});

describe('CategoriesPage coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useSearch as jest.Mock).mockReturnValue({ searchQuery: '' });
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });
    (api.accounts.update as jest.Mock).mockResolvedValue({});
    (api.accounts.delete as jest.Mock).mockResolvedValue({});
    window.confirm = jest.fn().mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('covers load error and empty states (no categories & search no-match)', async () => {
    (api.accounts.summary as jest.Mock).mockRejectedValueOnce(new Error('Cat fail'));
    const { unmount } = render(<CategoriesPage />);
    await waitFor(() => {
      expect(screen.getByText('Cat fail')).toBeInTheDocument();
    });
    unmount();

    (api.accounts.summary as jest.Mock).mockResolvedValueOnce({ accounts: [] });
    const r2 = render(<CategoriesPage />);
    await waitFor(() => {
      expect(screen.getByText('Aún no tienes categorías aquí')).toBeInTheDocument();
    });
    r2.unmount();

    (useSearch as jest.Mock).mockReturnValue({ searchQuery: 'NoCatXYZ' });
    (api.accounts.summary as jest.Mock).mockResolvedValueOnce({ accounts: sampleAccounts });
    render(<CategoriesPage />);
    await waitFor(() => {
      expect(screen.getByText(/No encontramos categorías que coincidan/i)).toBeInTheDocument();
    });
  });

  test('covers inactive toggle, reactivate/deactivate, delete protected/error, click, edit, and subaccount', async () => {
    render(<CategoriesPage />);

    await waitFor(() => {
      expect(screen.getByText('Salario')).toBeInTheDocument();
    });

    // Show/hide inactive
    expect(screen.queryByText('Rubro Viejo')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Inactivas \(1\)/i }));
    expect(screen.getByText('Rubro Viejo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ocultar inactivas/i }));

    // Account click
    fireEvent.click(screen.getByRole('button', { name: 'click-cat-inc' }));
    expect(mockPush).toHaveBeenCalledWith('/transactions?accountId=cat-inc');

    // Reactivate & Deactivate errors + success
    (api.accounts.update as jest.Mock).mockRejectedValueOnce(new Error('Cat react err'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'react-cat-inc' }));
    });
    expect(screen.getByText('Cat react err')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'react-cat-inc' }));
    });

    (api.accounts.update as jest.Mock).mockRejectedValueOnce(new Error('Cat deact err'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'deact-cat-inc' }));
    });
    expect(screen.getByText('Cat deact err')).toBeInTheDocument();

    // Delete: cancel, protected 400 -> deactivate button, generic error
    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'del-cat-inc' }));
    expect(api.accounts.delete).not.toHaveBeenCalled();

    (api.accounts.delete as jest.Mock).mockRejectedValueOnce({
      status: 400,
      message: 'movimientos',
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'del-cat-inc' }));
    });
    expect(screen.getByRole('button', { name: 'Desactivar categoría' })).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Desactivar categoría' }));
    });
    expect(api.accounts.update).toHaveBeenCalledWith('cat-inc', { status: AccountStatus.INACTIVE });

    (api.accounts.delete as jest.Mock).mockRejectedValueOnce({ status: 500, message: 'Cat 500' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'del-cat-inc' }));
    });
    expect(screen.getByText('Cat 500')).toBeInTheDocument();

    // Edit & Add Subcategory modal flows
    fireEvent.click(screen.getByRole('button', { name: 'edit-cat-inc' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'modal-success' }));
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'modal-close' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'modal-close' }));

    fireEvent.click(screen.getByRole('button', { name: 'sub-cat-exp' }));
    fireEvent.click(screen.getByRole('button', { name: 'modal-close' }));
  });
});
