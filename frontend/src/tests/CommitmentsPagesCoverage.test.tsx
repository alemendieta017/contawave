import React from 'react';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { AccountType, CommitmentDto, ContactDto } from '@sistema-contable/shared';
import SettleInstallmentModal from '../components/commitments/SettleInstallmentModal';
import CommitmentsPage from '../app/commitments/page';
import CommitmentDetailPage from '../app/commitments/[id]/page';
import NewCommitmentPage from '../app/commitments/new/page';
import { api } from '../services/api';
import type { AccountOption } from '../types/account';

const mockPush = jest.fn();
let mockRouteParams: { id?: string } = { id: 'comm-1' };

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  useParams: () => mockRouteParams,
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

jest.mock('../services/api', () => ({
  api: {
    commitments: {
      list: jest.fn(),
      get: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      settleInstallment: jest.fn(),
      addInstallment: jest.fn(),
      deleteInstallment: jest.fn(),
      deleteSettlement: jest.fn(),
    },
    contacts: {
      list: jest.fn(),
      create: jest.fn(),
    },
    accounts: {
      list: jest.fn(),
      summary: jest.fn(),
      create: jest.fn(),
    },
    currencies: {
      list: jest.fn(),
    },
  },
}));

jest.mock('../components/commitments/ContactsModal', () => ({
  __esModule: true,
  default: (props: {
    isOpen: boolean;
    onClose: () => void;
    contacts: ContactDto[];
    onSelectContact?: (c: ContactDto) => void;
  }) =>
    props.isOpen ? (
      <div data-testid="mock-contacts-modal">
        {props.contacts.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => {
              props.onSelectContact?.(c);
              props.onClose();
            }}
          >
            pick-contact-{c.id}
          </button>
        ))}
        <button type="button" onClick={props.onClose}>
          close-contacts-modal
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/commitments/RescheduleInstallmentModal', () => ({
  __esModule: true,
  default: (props: { isOpen: boolean; onClose: () => void; onSuccess: (c?: unknown) => void }) =>
    props.isOpen ? (
      <div data-testid="mock-reschedule-modal">
        <button type="button" onClick={() => props.onClose()}>
          close-reschedule
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/commitments/ForgiveInstallmentModal', () => ({
  __esModule: true,
  default: (props: { isOpen: boolean; onClose: () => void; onSuccess: (c?: unknown) => void }) =>
    props.isOpen ? (
      <div data-testid="mock-forgive-modal">
        <button type="button" onClick={() => props.onClose()}>
          close-forgive
        </button>
      </div>
    ) : null,
}));

jest.mock('../components/transactions/AccountPickerSheet', () => ({
  __esModule: true,
  default: (props: {
    label?: string;
    accounts: AccountOption[];
    onSelect: (acc: AccountOption) => void;
    onQuickCreateAccount?: (name: string) => void;
  }) => (
    <div data-testid="mock-picker-sheet">
      <span>{props.label}</span>
      {props.accounts.map((acc) => (
        <button key={acc.id} type="button" onClick={() => props.onSelect(acc)}>
          pick-acc-{acc.id}
        </button>
      ))}
      {props.onQuickCreateAccount && (
        <button type="button" onClick={() => props.onQuickCreateAccount?.('Nueva Rápida')}>
          quick-create-acc
        </button>
      )}
    </div>
  ),
}));

jest.mock('../components/AccountModal', () => ({
  __esModule: true,
  default: (props: {
    initialName?: string;
    initialType?: string;
    onClose: () => void;
    onSuccess: (acc?: unknown) => void;
  }) => (
    <div data-testid="mock-account-modal">
      <button
        type="button"
        onClick={() =>
          props.onSuccess({
            id: 'acc-quick-created',
            name: props.initialName || 'Creada',
            type: props.initialType || 'ASSET',
            isCashOrBank: true,
            status: 'ACTIVE',
            balance: 0,
          })
        }
      >
        save-quick-acc
      </button>
      <button type="button" onClick={props.onClose}>
        close-quick-acc
      </button>
    </div>
  ),
}));

const baseCurrency = { id: 'cur-pyg', code: 'PYG', symbol: '₲', decimalPlaces: 0, isBase: true };

const sampleContacts: ContactDto[] = [
  { id: 'contact-1', name: 'Ana Gómez', notes: null, createdAt: '2026-10-01T00:00:00Z' },
  { id: 'contact-2', name: 'Luis Pérez', notes: null, createdAt: '2026-10-01T00:00:00Z' },
];

const sampleAccounts: AccountOption[] = [
  {
    id: 'acc-cash',
    name: 'Banco Itaú',
    type: AccountType.ASSET,
    isCashOrBank: true,
    status: 'ACTIVE',
    balance: 5000000,
    currencyCode: 'PYG',
    currencySymbol: '₲',
  },
  {
    id: 'acc-inc',
    name: 'Consultoría',
    type: AccountType.INCOME,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
  },
  {
    id: 'acc-exp',
    name: 'Alquiler Oficina',
    type: AccountType.EXPENSE,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
  },
];

function makeRichCommitment(overrides?: Partial<CommitmentDto>): CommitmentDto {
  return {
    id: 'comm-1',
    contactId: 'contact-1',
    contactName: 'Ana Gómez',
    direction: 'INFLOW',
    originType: 'CATEGORY',
    description: 'Diseño Web',
    notes: 'nota especial',
    totalAmount: 1000000,
    settledAmount: 0,
    pendingAmount: 1000000,
    status: 'OVERDUE',
    controlAccountId: 'acc-ar',
    controlAccountName: 'Cuentas por Cobrar',
    cashAccountId: 'acc-cash',
    cashAccountName: 'Banco Itaú',
    categoryAccountId: 'acc-inc',
    categoryAccountName: 'Consultoría',
    originBadgeText: 'Por Ventas / Servicios',
    initialTransactionId: 'tx-1',
    initialTransaction: {
      id: 'tx-1',
      accountingDate: '2026-10-01',
      description: 'Diseño Web',
      entries: [
        {
          accountId: 'acc-ar',
          accountName: 'Cuentas por Cobrar',
          entryType: 'DEBIT',
          amount: 1000000,
        },
        { accountId: 'acc-inc', accountName: 'Consultoría', entryType: 'CREDIT', amount: 1000000 },
      ],
    },
    nextDueDate: '2026-10-15',
    hasNoDateInstallments: false,
    createdAt: '2026-10-01T12:00:00Z',
    installments: [
      {
        id: 'inst-1',
        commitmentId: 'comm-1',
        installmentNumber: 1,
        amount: 600000,
        settledAmount: 0,
        pendingAmount: 600000,
        dueDate: '2026-10-15',
        status: 'OVERDUE',
        settlements: [],
      },
      {
        id: 'inst-2',
        commitmentId: 'comm-1',
        installmentNumber: 2,
        amount: 400000,
        settledAmount: 0,
        pendingAmount: 400000,
        dueDate: null,
        status: 'PENDING',
        settlements: [],
      },
    ],
    ...overrides,
  };
}

describe('SettleInstallmentModal coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('returns null when closed, closes on Escape, validates inputs, handles partial outflow settle & errors', async () => {
    const commitment = makeRichCommitment({ direction: 'OUTFLOW' });
    const installment = commitment.installments[0];
    const onClose = jest.fn();
    const onSuccess = jest.fn();

    const { rerender } = render(
      <SettleInstallmentModal
        isOpen={false}
        onClose={onClose}
        commitment={commitment}
        installment={installment}
        cashAccounts={sampleAccounts}
        baseCurrency={baseCurrency}
        onSuccess={onSuccess}
      />,
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Render with no cash accounts to hit validation error
    rerender(
      <SettleInstallmentModal
        isOpen={true}
        onClose={onClose}
        commitment={commitment}
        installment={installment}
        cashAccounts={[]}
        baseCurrency={baseCurrency}
        onSuccess={onSuccess}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Pago/i }));
    expect(screen.getByText('Selecciona una cuenta de Caja o Banco.')).toBeInTheDocument();

    // Escape closes modal
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Render with cash accounts
    rerender(
      <SettleInstallmentModal
        isOpen={true}
        onClose={onClose}
        commitment={commitment}
        installment={installment}
        cashAccounts={sampleAccounts}
        baseCurrency={baseCurrency}
        onSuccess={onSuccess}
      />,
    );

    const amountInput = screen.getByRole('textbox') as HTMLInputElement;
    // Too large -> validation error
    fireEvent.change(amountInput, { target: { value: '9999999' } });
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Pago/i }));
    expect(
      screen.getByText('Ingresa un monto mayor a 0 y no superior al saldo pendiente.'),
    ).toBeInTheDocument();

    // Reset via "Usar total pendiente"
    fireEvent.click(screen.getByRole('button', { name: /Usar total pendiente/i }));
    expect(amountInput.value).toBe('600.000');

    // Partial payment enables remainder panel & date input
    fireEvent.change(amountInput, { target: { value: '200000' } });
    expect(screen.getByText(/Entrega parcial/i)).toBeInTheDocument();

    const dateInputs = document.querySelectorAll('input[type="date"]');
    fireEvent.change(dateInputs[1], { target: { value: '2026-12-01' } });

    // API error branch
    (api.commitments.settleInstallment as jest.Mock).mockRejectedValueOnce(new Error('Settle err'));
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Pago/i }));
    await waitFor(() => {
      expect(screen.getByText('Settle err')).toBeInTheDocument();
    });

    // API success branch with remainder date
    (api.commitments.settleInstallment as jest.Mock).mockResolvedValueOnce(commitment);
    fireEvent.click(screen.getByRole('button', { name: /Confirmar Pago/i }));
    await waitFor(() => {
      expect(api.commitments.settleInstallment).toHaveBeenCalledWith('inst-1', {
        cashAccountId: 'acc-cash',
        amount: 200000,
        settledAt: expect.any(String),
        newDueDateForRemainder: '2026-12-01',
      });
      expect(onSuccess).toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledTimes(2);
    });
  });
});

describe('CommitmentsPage coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.contacts.list as jest.Mock).mockResolvedValue(sampleContacts);
    (api.accounts.list as jest.Mock).mockResolvedValue(sampleAccounts);
    (api.currencies.list as jest.Mock).mockResolvedValue([baseCurrency]);
  });

  test('covers load error banner', async () => {
    (api.commitments.list as jest.Mock).mockRejectedValueOnce(new Error('List failed'));
    render(<CommitmentsPage />);
    await waitFor(() => {
      expect(screen.getByText('List failed')).toBeInTheDocument();
    });
  });

  test('covers filters, search, menu, expand accordion, agenda view, pagination, and modals', async () => {
    const overdue = makeRichCommitment({ id: 'c-over', status: 'OVERDUE' });
    const partial = makeRichCommitment({
      id: 'c-part',
      direction: 'OUTFLOW',
      status: 'PARTIAL',
      description: 'Hosting anual',
      contactName: 'Proveedor Cloud',
      settledAmount: 200000,
      pendingAmount: 800000,
      hasNoDateInstallments: true,
      installments: [
        {
          id: 'inst-p1',
          commitmentId: 'c-part',
          installmentNumber: 1,
          amount: 1000000,
          settledAmount: 200000,
          pendingAmount: 800000,
          dueDate: '2026-11-25',
          status: 'PARTIAL',
          settlements: [],
        },
      ],
    });
    const paid = makeRichCommitment({
      id: 'c-paid',
      direction: 'INFLOW',
      status: 'PAID',
      description: 'Proyecto Cerrado',
      settledAmount: 500000,
      pendingAmount: 0,
      totalAmount: 500000,
      installments: [
        {
          id: 'inst-paid',
          commitmentId: 'c-paid',
          installmentNumber: 1,
          amount: 500000,
          settledAmount: 500000,
          pendingAmount: 0,
          dueDate: '2026-09-01',
          status: 'PAID',
          settlements: [],
        },
      ],
    });

    const extraScheduled = Array.from({ length: 10 }, (_, idx) =>
      makeRichCommitment({
        id: `c-extra-${idx}`,
        description: `Extra ${idx}`,
        status: 'PENDING',
        installments: [
          {
            id: `inst-extra-${idx}`,
            commitmentId: `c-extra-${idx}`,
            installmentNumber: 1,
            amount: 100000,
            settledAmount: 0,
            pendingAmount: 100000,
            dueDate: `2026-12-${String(idx + 1).padStart(2, '0')}`,
            status: 'PENDING',
            settlements: [],
          },
        ],
      }),
    );

    (api.commitments.list as jest.Mock).mockResolvedValue({
      commitments: [overdue, partial, paid, ...extraScheduled],
      kpis: {
        receivableTotal: 2000000,
        payableTotal: 800000,
        netBalance: 1200000,
        receivableInstallmentsCount: 12,
        overdueReceivableCount: 1,
        overduePayableCount: 1,
        noDateCount: 1,
        payableInstallmentsCount: 1,
        nextPayableDueDate: '2026-11-25',
      },
    });

    render(<CommitmentsPage />);

    await waitFor(() => {
      expect(screen.getByText('Diseño Web')).toBeInTheDocument();
    });

    // Direction tabs
    fireEvent.click(screen.getByRole('button', { name: 'Cuentas por Pagar' }));
    expect(screen.getByText('Hosting anual')).toBeInTheDocument();
    expect(screen.queryByText('Diseño Web')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Todos' }));

    // Status chips
    fireEvent.click(screen.getByRole('button', { name: 'Vencidos' }));
    expect(screen.getByText('Diseño Web')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Pagos parciales' }));
    expect(screen.getByText('Hosting anual')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sin fecha / Abiertos' }));
    expect(screen.getByText('Diseño Web')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Saldados' }));
    expect(screen.getByText('Proyecto Cerrado')).toBeInTheDocument();

    // Expand paid card to verify "Saldada" label
    fireEvent.click(screen.getAllByRole('button', { name: 'Ver cuotas' })[0]);
    expect(screen.getAllByText('Saldada').length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', { name: 'Ver todos' }));

    // Search empty state
    const searchInput = screen.getByPlaceholderText('Buscar contacto o concepto...');
    fireEvent.change(searchInput, { target: { value: 'zzzz-no-match' } });
    expect(screen.getByText('No hay compromisos con este filtro')).toBeInTheDocument();
    fireEvent.change(searchInput, { target: { value: '' } });

    // Contacts modal open/close
    fireEvent.click(screen.getByRole('button', { name: /Contactos/i }));
    expect(screen.getByTestId('mock-contacts-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'close-contacts-modal' }));

    // Context menu -> Escape, Reprogramar, Condonar
    fireEvent.click(screen.getAllByRole('button', { name: 'Más acciones' })[0]);
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Más acciones' })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Reprogramar o quitar fecha/i }));
    expect(screen.getByTestId('mock-reschedule-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'close-reschedule' }));

    fireEvent.click(screen.getAllByRole('button', { name: 'Más acciones' })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Condonar saldo/i }));
    expect(screen.getByTestId('mock-forgive-modal')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'close-forgive' }));

    // Quick settle button opens modal
    fireEvent.click(screen.getAllByRole('button', { name: /^Cobrar$/i })[0]);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar modal' }));

    // Switch to AGENDA view mode & paginate
    fireEvent.click(screen.getByRole('button', { name: /Agenda de Cuotas/i }));
    expect(screen.getByText(/Vencimientos programados/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Sin fecha \/ Abiertos/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Siguiente/i }));
    fireEvent.click(screen.getByRole('button', { name: /Anterior/i }));

    // Click "Asignar fecha" on unscheduled installment
    fireEvent.click(screen.getByRole('button', { name: /Asignar fecha/i }));
    expect(screen.getByTestId('mock-reschedule-modal')).toBeInTheDocument();
  });
});

describe('CommitmentDetailPage coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = { id: 'comm-1' };
    (api.contacts.list as jest.Mock).mockResolvedValue(sampleContacts);
    (api.accounts.list as jest.Mock).mockResolvedValue(sampleAccounts);
    (api.currencies.list as jest.Mock).mockResolvedValue([baseCurrency]);
    window.confirm = jest.fn().mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('shows not-found error state when commitment fails to load', async () => {
    (api.commitments.get as jest.Mock).mockRejectedValueOnce(new Error('No existe'));
    render(<CommitmentDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('No existe')).toBeInTheDocument();
    });
  });

  test('covers edit meta, add/delete installment, delete settlement, delete commitment, and modals', async () => {
    const rich = makeRichCommitment({
      settledAmount: 0,
      installments: [
        {
          id: 'inst-1',
          commitmentId: 'comm-1',
          installmentNumber: 1,
          amount: 600000,
          settledAmount: 0,
          pendingAmount: 600000,
          dueDate: '2026-10-15',
          status: 'OVERDUE',
          settlements: [
            {
              id: 'set-1',
              installmentId: 'inst-1',
              settlementType: 'FORGIVEN',
              amount: 50000,
              settledAt: '2026-10-16',
              cashAccountId: null,
              cashAccountName: null,
              transactionId: 'tx-s1',
              journalEntryId: 'je-s1',
              createdAt: '2026-10-16T00:00:00.000Z',
            },
          ],
        },
        {
          id: 'inst-2',
          commitmentId: 'comm-1',
          installmentNumber: 2,
          amount: 400000,
          settledAmount: 400000,
          pendingAmount: 0,
          dueDate: null,
          status: 'PAID',
          settlements: [],
        },
      ],
    });
    (api.commitments.get as jest.Mock).mockResolvedValue(rich);
    (api.commitments.update as jest.Mock).mockResolvedValue({ ...rich, description: 'Editado' });
    (api.commitments.addInstallment as jest.Mock).mockResolvedValue(rich);
    (api.commitments.deleteInstallment as jest.Mock).mockResolvedValue(rich);
    (api.commitments.deleteSettlement as jest.Mock).mockResolvedValue(rich);
    (api.commitments.delete as jest.Mock).mockResolvedValue({});

    render(<CommitmentDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Transacción vinculada')).toBeInTheDocument();
    });

    expect(screen.getByText('Condonación / Incobrable')).toBeInTheDocument();

    // Edit metadata error & success
    fireEvent.click(screen.getByRole('button', { name: /Editar/i }));
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Editado' } });
    fireEvent.change(screen.getByLabelText('Notas'), { target: { value: 'Nuevas notas' } });
    (api.commitments.update as jest.Mock).mockRejectedValueOnce(new Error('Err meta'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    });
    expect(screen.getByText('Err meta')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    });
    expect(api.commitments.update).toHaveBeenCalledTimes(2);

    // Add installment validation & submit
    fireEvent.click(screen.getByRole('button', { name: /Agregar cuota/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    expect(screen.getByText('El monto de la nueva cuota debe ser mayor a 0.')).toBeInTheDocument();

    const addInput = screen.getByPlaceholderText('0');
    fireEvent.change(addInput, { target: { value: '150000' } });
    fireEvent.click(screen.getByLabelText(/Dejar esta nueva cuota sin fecha definida/i));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Agregar' }));
    });
    expect(api.commitments.addInstallment).toHaveBeenCalledWith('comm-1', {
      amount: 150000,
      dueDate: null,
    });

    // Delete installment (cancel then confirm)
    const delInstBtns = screen.getAllByTitle('Eliminar cuota');
    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(delInstBtns[0]);
    expect(api.commitments.deleteInstallment).not.toHaveBeenCalled();

    (window.confirm as jest.Mock).mockReturnValueOnce(true);
    await act(async () => {
      fireEvent.click(delInstBtns[0]);
    });
    expect(api.commitments.deleteInstallment).toHaveBeenCalledWith('comm-1', 'inst-1');

    // Delete settlement
    (window.confirm as jest.Mock).mockReturnValueOnce(true);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }));
    });
    expect(api.commitments.deleteSettlement).toHaveBeenCalledWith('set-1');

    // Delete commitment (error then success)
    (api.commitments.delete as jest.Mock).mockRejectedValueOnce(new Error('No borrar'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Eliminar compromiso/i }));
    });
    expect(screen.getByText('No borrar')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Eliminar compromiso/i }));
    });
    expect(mockPush).toHaveBeenCalledWith('/commitments');
  });
});

describe('NewCommitmentPage coverage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.contacts.list as jest.Mock).mockResolvedValue(sampleContacts);
    (api.accounts.summary as jest.Mock).mockResolvedValue(sampleAccounts);
    (api.currencies.list as jest.Mock).mockResolvedValue([baseCurrency]);
    window.confirm = jest.fn().mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('covers installments mode, frequency presets, origin switching, quick create account, submit & cancel', async () => {
    (api.commitments.create as jest.Mock).mockResolvedValue({ id: 'created-99' });

    render(<NewCommitmentPage />);

    await waitFor(() => {
      expect(screen.getByText('¿Quién y por qué concepto?')).toBeInTheDocument();
    });

    // Switch direction to OUTFLOW
    fireEvent.click(screen.getByRole('button', { name: /Debo \(Cuentas por pagar\)/i }));

    // Pick contact via mock modal
    fireEvent.click(screen.getByRole('button', { name: /Seleccionar o crear contacto/i }));
    fireEvent.click(screen.getByRole('button', { name: 'pick-contact-contact-1' }));

    // Description & notes
    fireEvent.change(
      screen.getByPlaceholderText('Servicio prestado, Venta de Producto, Prestamo, Compra...'),
      { target: { value: 'Compra equipo' } },
    );
    fireEvent.change(
      screen.getByPlaceholderText(
        'Alias bancario, referencia de factura o condiciones acordadas...',
      ),
      { target: { value: 'Ref 123' } },
    );

    // Amount
    fireEvent.change(screen.getByPlaceholderText('0'), { target: { value: '900000' } });

    // Single mode no-date toggle
    fireEvent.click(screen.getByRole('button', { name: /Sin fecha definida/i }));
    fireEvent.click(screen.getByRole('button', { name: /Con fecha esperada/i }));

    // Switch to installments mode and exercise presets & frequency
    fireEvent.click(screen.getByRole('button', { name: 'En cuotas' }));
    fireEvent.click(screen.getByRole('button', { name: '3x' }));
    fireEvent.change(screen.getByDisplayValue('Mensual'), { target: { value: 'BIWEEKLY' } });
    fireEvent.click(screen.getByRole('button', { name: /Recalcular cuotas iguales/i }));

    // Toggle noDate on installment 1 checkbox
    const noDateCheckbox = screen.getByLabelText('Sin fecha cuota 1');
    fireEvent.click(noDateCheckbox);
    expect(noDateCheckbox).toBeChecked();

    // Quick create cash account
    fireEvent.click(screen.getByRole('button', { name: 'quick-create-acc' }));
    fireEvent.click(screen.getByRole('button', { name: 'save-quick-acc' }));

    // Switch to CATEGORY origin & quick create category
    fireEvent.click(screen.getByRole('button', { name: /Compra o gasto acordado/i }));
    fireEvent.click(screen.getByRole('button', { name: 'quick-create-acc' }));
    fireEvent.click(screen.getByRole('button', { name: 'save-quick-acc' }));

    // Switch to CAPITAL_ADJUSTMENT
    fireEvent.click(screen.getByRole('button', { name: /Saldo anterior \/ Ajuste/i }));

    // Cancel confirm false keeps user on page
    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(mockPush).not.toHaveBeenCalled();

    // Submit error then success
    (api.commitments.create as jest.Mock).mockRejectedValueOnce(new Error('Create fail'));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar Compromiso' }));
    });
    expect(screen.getByText('Create fail')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Guardar Compromiso' }));
    });
    expect(mockPush).toHaveBeenCalledWith('/commitments/created-99');
  });

  test('covers metadata load error branch', async () => {
    (api.contacts.list as jest.Mock).mockRejectedValueOnce(new Error('Meta fail'));
    render(<NewCommitmentPage />);
    await waitFor(() => {
      expect(screen.getByText('Meta fail')).toBeInTheDocument();
    });
  });
});
