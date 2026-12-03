import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AccountType, LoanDto } from '@sistema-contable/shared';
import LoansPage from '../app/loans/page';
import LoanDetailPage from '../app/loans/[id]/page';
import LoanPlanForm, { CurrencyItem } from '../components/loans/LoanPlanForm';
import PayLoanInstallmentModal from '../components/loans/PayLoanInstallmentModal';
import DeleteLoanPaymentModal from '../components/loans/DeleteLoanPaymentModal';
import DeleteLoanModal from '../components/loans/DeleteLoanModal';
import { api } from '../services/api';
import type { AccountOption } from '../types/account';

const mockPush = jest.fn();
let mockRouteParams: { id?: string } = { id: 'loan-1' };
let mockSearchParams = new URLSearchParams();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  useParams: () => mockRouteParams,
  useSearchParams: () => mockSearchParams,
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
    loans: {
      list: jest.fn(),
      get: jest.fn(),
      create: jest.fn(),
      updatePlan: jest.fn(),
      payInstallment: jest.fn(),
      deleteAllocation: jest.fn(),
      delete: jest.fn(),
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

const baseCurrency: CurrencyItem = {
  id: 'cur-pyg',
  code: 'PYG',
  name: 'Guaraní Paraguayo',
  symbol: '₲',
  decimalPlaces: 0,
  isBase: true,
};

const sampleAccounts: AccountOption[] = [
  {
    id: 'acc-bank',
    name: 'Banco Itaú',
    type: AccountType.ASSET,
    isCashOrBank: true,
    status: 'ACTIVE',
    balance: 15000000,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'acc-int',
    name: 'Intereses y Cargos Financieros',
    type: AccountType.EXPENSE,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'acc-seg',
    name: 'Seguros',
    type: AccountType.EXPENSE,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
  {
    id: 'acc-inc',
    name: 'Descuentos Obtenidos',
    type: AccountType.INCOME,
    isCashOrBank: false,
    status: 'ACTIVE',
    balance: 0,
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
  },
];

function makeSampleLoan(overrides?: Partial<LoanDto>): LoanDto {
  return {
    id: 'loan-1',
    name: 'Préstamo Auto Itaú',
    currencyId: 'cur-pyg',
    currencyCode: 'PYG',
    currencySymbol: '₲',
    decimalPlaces: 0,
    rateToBase: 1,
    initialPrincipal: 1000000,
    annualRate: 13.5,
    openingDate: '2026-10-15',
    startInstallmentNumber: 1,
    totalInstallmentsCount: 2,
    liabilityAccountId: 'acc-loan-1',
    liabilityAccountName: 'Préstamo Auto Itaú',
    defaultPaymentAccountId: 'acc-bank',
    defaultPaymentAccountName: 'Banco Itaú',
    initialTransactionId: 'tx-init-1',
    initialTransaction: {
      id: 'tx-init-1',
      accountingDate: '2026-10-15',
      description: '[Préstamo] Desembolso · Préstamo Auto Itaú',
      entries: [],
    },
    status: 'ACTIVE',
    paidPrincipal: 500000,
    pendingPrincipal: 500000,
    paidChargesTotal: 50000,
    totalPaid: 550000,
    progressPercent: 50,
    paidInstallmentsCount: 1,
    pendingInstallmentsCount: 1,
    nextDueDate: '2026-12-05',
    nextInstallmentNumber: 2,
    nextInstallmentPendingTotal: 560000,
    isNextOverdue: false,
    activeMovementsCount: 1,
    capitalAdjustmentsCount: 0,
    deleteActionPreview: 'BLOCKED',
    chargeColumns: [
      {
        id: 'col-int',
        name: 'Interés',
        expenseAccountId: 'acc-int',
        expenseAccountName: 'Intereses y Cargos Financieros',
        isActive: true,
        sortOrder: 0,
        hasAllocations: true,
      },
      {
        id: 'col-seg',
        name: 'Seguros',
        expenseAccountId: 'acc-seg',
        expenseAccountName: 'Seguros',
        isActive: false,
        sortOrder: 1,
        hasAllocations: false,
      },
    ],
    installments: [
      {
        id: 'inst-1',
        loanId: 'loan-1',
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 500000,
        charges: { 'col-int': 50000, 'col-seg': 10000 },
        paidPrincipal: 500000,
        pendingPrincipal: 0,
        paidCharges: { 'col-int': 50000, 'col-seg': 0 },
        pendingCharges: { 'col-int': 0, 'col-seg': 0 },
        scheduledTotal: 560000,
        paidTotal: 550000,
        pendingTotal: 0,
        status: 'PAID',
        isOverdue: false,
        allocations: [
          {
            id: 'alloc-1',
            installmentId: 'inst-1',
            transactionId: 'tx-pay-1',
            principalJournalEntryId: 'je-1',
            allocatedPrincipal: 500000,
            allocatedCharges: { 'col-int': 50000 },
            totalAmount: 550000,
            paidAt: '2026-11-05',
            paymentAccountId: 'acc-bank',
            paymentAccountName: 'Banco Itaú',
            createdAt: '2026-11-05T10:00:00Z',
          },
        ],
      },
      {
        id: 'inst-2',
        loanId: 'loan-1',
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 500000,
        charges: { 'col-int': 60000, 'col-seg': 0 },
        paidPrincipal: 0,
        pendingPrincipal: 500000,
        paidCharges: { 'col-int': 0, 'col-seg': 0 },
        pendingCharges: { 'col-int': 60000, 'col-seg': 0 },
        scheduledTotal: 560000,
        paidTotal: 0,
        pendingTotal: 560000,
        status: 'PENDING',
        isOverdue: false,
        allocations: [],
      },
    ],
    createdAt: '2026-10-15T10:00:00Z',
    ...overrides,
  };
}

describe('Loans UI & Components (Spec 02)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = { id: 'loan-1' };
    mockSearchParams = new URLSearchParams();
  });

  test('LoansPage renders 4 KPIs, expands upcoming installments, toggles Agenda de Cuotas, and opens Pay modal', async () => {
    const sampleLoan = makeSampleLoan();
    (api.loans.list as jest.Mock).mockResolvedValue({
      kpis: {
        totalPendingPrincipalBase: 500000,
        monthlyLoadBase: 560000,
        activeLoansCount: 1,
        settledLoansCount: 0,
        pendingInstallmentsCount: 1,
        paidInstallmentsCount: 1,
        nextInstallment: {
          loanId: 'loan-1',
          loanName: 'Préstamo Auto Itaú',
          installmentId: 'inst-2',
          installmentNumber: 2,
          dueDate: '2026-12-05',
          pendingTotal: 560000,
          pendingTotalBase: 560000,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
          isOverdue: false,
        },
      },
      loans: [sampleLoan],
    });
    (api.accounts.summary as jest.Mock).mockResolvedValue(sampleAccounts);
    (api.currencies.list as jest.Mock).mockResolvedValue([baseCurrency]);

    render(<LoansPage />);

    await waitFor(() => {
      expect(screen.getByText('Cartera de Préstamos')).toBeInTheDocument();
    });

    // 4 KPIs including brand gradient hero
    const [heroLabel] = screen.getAllByText('Capital Pendiente');
    expect(heroLabel.closest('.bg-brand-gradient')).toBeInTheDocument();
    expect(screen.getByText('Próxima Cuota')).toBeInTheDocument();
    expect(screen.getByText('Cuotas del mes')).toBeInTheDocument();
    expect(screen.getByText('Créditos Activos')).toBeInTheDocument();

    // Friendly non-technical labels on loan card & no redundant inline 'Pagar' button in expanded preview
    expect(screen.getByText(/Tasa 13\.5%/i)).toBeInTheDocument();
    expect(screen.getByText(/Cuenta vinculada: Préstamo Auto Itaú/i)).toBeInTheDocument();
    expect(screen.getByText(/Cuenta débito: Banco Itaú/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pagar cuota #2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pagar' })).not.toBeInTheDocument();

    // First active loan expanded showing pending installment #2 and dynamic column
    expect(screen.getByText('#2')).toBeInTheDocument();

    // Switch to Agenda de Cuotas
    fireEvent.click(screen.getByRole('button', { name: /Agenda de Cuotas/i }));
    expect(screen.getByText(/Cuota #2 \/ 2/i)).toBeInTheDocument();

    // Open Pay modal from Agenda row
    fireEvent.click(screen.getByRole('button', { name: 'Pagar' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText(/Pagar cuota #2/i)).toBeInTheDocument();
  });

  test('LoanPlanForm create mode supports recalculate + Deshacer, custom charge column drawer, and submit', async () => {
    (api.loans.create as jest.Mock).mockResolvedValue(makeSampleLoan({ id: 'loan-created' }));

    render(<LoanPlanForm mode="create" accounts={sampleAccounts} currencies={[baseCurrency]} />);

    const nameInput = screen.getByLabelText(/Nombre del préstamo/i);
    fireEvent.change(nameInput, { target: { value: 'Préstamo Personal' } });
    expect(
      screen.getByText(/Se creará la cuenta de pasivo «Préstamo Personal»/i),
    ).toBeInTheDocument();

    // Modify calculator count from 12 -> 6 and recalculate + Deshacer
    const countInput = screen.getByLabelText(/Cuotas totales/i) as HTMLInputElement;
    fireEvent.change(countInput, { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: /Recalcular tabla/i }));

    expect(screen.getByText(/\(6 cuotas #1 a #6\)/i)).toBeInTheDocument();
    const undoBtn = screen.getByRole('button', { name: 'Deshacer' });
    fireEvent.click(undoBtn);
    expect(screen.getByText(/\(12 cuotas #1 a #12\)/i)).toBeInTheDocument();

    // Open column drawer & add preset fixed column
    fireEvent.click(screen.getByRole('button', { name: /Agregar columna de cargo/i }));
    fireEvent.click(screen.getByRole('button', { name: /Gasto fijo mensual/i }));
    fireEvent.click(screen.getByRole('button', { name: /Aplicar columna/i }));

    expect(screen.getByText('Gastos Adm.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Guardar Préstamo' }));

    await waitFor(() => {
      expect(api.loans.create).toHaveBeenCalledTimes(1);
    });
    expect(api.loans.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Préstamo Personal',
        openingMode: 'NEW',
        chargeColumns: expect.arrayContaining([
          expect.objectContaining({ name: 'Interés', expenseAccountId: 'acc-int' }),
          expect.objectContaining({ name: 'Gastos Adm.' }),
        ]),
      }),
    );
    expect(mockPush).toHaveBeenCalledWith('/loans/loan-created');
  });

  test('LoanPlanForm edit mode protects PAID installments and requires capital adjustment on delta != 0', async () => {
    const sampleLoan = makeSampleLoan();
    (api.loans.updatePlan as jest.Mock).mockResolvedValue(sampleLoan);

    render(
      <LoanPlanForm
        mode="edit"
        initialLoan={sampleLoan}
        accounts={sampleAccounts}
        currencies={[baseCurrency]}
      />,
    );

    // Header pill uses clear non-verbose copy and section 3 title matches user wording
    expect(screen.getByText('1 cuota pagada')).toBeInTheDocument();
    expect(screen.getByText('3. Verificá tus cambios antes de guardar')).toBeInTheDocument();

    // Tab 'Incluir pagadas' shows non-editable PAID row labeled simply 'Pagada'
    fireEvent.click(screen.getByRole('tab', { name: 'Incluir pagadas' }));
    expect(screen.getByText('Pagada')).toBeInTheDocument();
    expect(screen.queryByText(/Protegida/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Capital cuota #1')).not.toBeInTheDocument();

    // Change pending principal of #2 from 500,000 -> 400,000 (-100,000)
    const cap2Input = screen.getByLabelText('Capital cuota #2');
    fireEvent.change(cap2Input, { target: { value: '400000' } });

    expect(screen.getByText(/El capital pendiente cambió en - ₲ 100.000/i)).toBeInTheDocument();

    // Pick CAPITAL_ADJUSTMENT
    fireEvent.click(screen.getByRole('button', { name: /Ajuste contra Capital/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios del préstamo' }));

    await waitFor(() => {
      expect(api.loans.updatePlan).toHaveBeenCalledTimes(1);
    });
    expect(api.loans.updatePlan).toHaveBeenCalledWith(
      'loan-1',
      expect.objectContaining({
        capitalAdjustment: expect.objectContaining({ type: 'CAPITAL_ADJUSTMENT' }),
      }),
    );
    expect(mockPush).toHaveBeenCalledWith('/loans/loan-1');
  });

  test('PayLoanInstallmentModal, DeleteLoanPaymentModal, DeleteLoanModal, and LoanDetailPage interactions work cleanly', async () => {
    const loan = makeSampleLoan();
    const pendingInst = loan.installments[1];
    const paidInst = loan.installments[0];
    const onPaySuccess = jest.fn();

    (api.loans.payInstallment as jest.Mock).mockResolvedValue(loan);

    const { rerender } = render(
      <PayLoanInstallmentModal
        isOpen={true}
        onClose={jest.fn()}
        loan={loan}
        installment={pendingInst}
        accounts={sampleAccounts}
        onSuccess={onPaySuccess}
      />,
    );

    const principalField = screen.getByLabelText(/Capital \(₲\)/i) as HTMLInputElement;
    expect(principalField.value).toBe('500.000');

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => {
      expect(api.loans.payInstallment).toHaveBeenCalledWith(
        'inst-2',
        expect.objectContaining({
          paymentAccountId: 'acc-bank',
          allocatedPrincipal: 500000,
          allocatedCharges: { 'col-int': 60000 },
        }),
      );
    });
    expect(onPaySuccess).toHaveBeenCalled();

    // Clean delete payment modal
    const onDeletePaySuccess = jest.fn();
    (api.loans.deleteAllocation as jest.Mock).mockResolvedValue(loan);
    rerender(
      <DeleteLoanPaymentModal
        isOpen={true}
        onClose={jest.fn()}
        loan={loan}
        installment={paidInst}
        onSuccess={onDeletePaySuccess}
      />,
    );
    expect(screen.getByText('Eliminar pago de cuota')).toBeInTheDocument();
    expect(
      screen.getByText(/Se eliminará el movimiento asociado en el Libro Diario/i),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Eliminar pago' }));
    await waitFor(() => {
      expect(api.loans.deleteAllocation).toHaveBeenCalledWith('alloc-1');
    });

    // Delete modal: BLOCKED vs DELETE (without and with capital adjustments)
    const onDeleted = jest.fn();
    (api.loans.delete as jest.Mock).mockResolvedValue({ success: true, action: 'DELETED' });
    rerender(
      <DeleteLoanModal
        isOpen={true}
        onClose={jest.fn()}
        loan={makeSampleLoan({ deleteActionPreview: 'BLOCKED', activeMovementsCount: 2 })}
        onDeleted={onDeleted}
      />,
    );
    expect(screen.getByText(/No se puede eliminar este préstamo/i)).toBeInTheDocument();
    expect(screen.getByText(/Todavía hay 2 pagos de cuotas registrados/i)).toBeInTheDocument();
    expect(screen.queryByText(/Integridad contable garantizada/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Confirmar/i })).not.toBeInTheDocument();

    rerender(
      <DeleteLoanModal
        isOpen={true}
        onClose={jest.fn()}
        loan={makeSampleLoan({
          deleteActionPreview: 'DELETE',
          activeMovementsCount: 0,
          capitalAdjustmentsCount: 0,
        })}
        onDeleted={onDeleted}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar eliminación' }));
    await waitFor(() => {
      expect(api.loans.delete).toHaveBeenCalledWith('loan-1');
    });

    rerender(
      <DeleteLoanModal
        isOpen={true}
        onClose={jest.fn()}
        loan={makeSampleLoan({
          deleteActionPreview: 'DELETE',
          activeMovementsCount: 0,
          capitalAdjustmentsCount: 2,
        })}
        onDeleted={onDeleted}
      />,
    );
    expect(screen.getByText(/2 ajustes de capital vinculados/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar eliminación' })).toBeInTheDocument();

    // LoanDetailPage displays archived column with historical amounts and action links
    (api.loans.get as jest.Mock).mockResolvedValue(loan);
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });
    render(<LoanDetailPage />);

    await waitFor(() => {
      expect(screen.getByText('Préstamo Auto Itaú')).toBeInTheDocument();
    });
    expect(screen.getByRole('link', { name: /Editar préstamo/i })).toHaveAttribute(
      'href',
      '/loans/loan-1/edit',
    );
    expect(screen.getByRole('link', { name: /Adelantar capital/i })).toHaveAttribute(
      'href',
      '/loans/loan-1/edit?intent=prepay',
    );
    expect(screen.getByText('(archivada)')).toBeInTheDocument();
    expect(screen.getByText('→ Préstamo Auto Itaú')).toBeInTheDocument();
    expect(screen.getByText('→ Intereses y Cargos Financieros')).toBeInTheDocument();
    expect(screen.getByText('→ Seguros')).toBeInTheDocument();
  });

  test('enforces FIFO UI, guides capital overpayment to Adelantar capital without markInstallmentSettled, and supports partial payment + extra charges', async () => {
    const multiPendingLoan = makeSampleLoan({
      totalInstallmentsCount: 3,
      pendingInstallmentsCount: 2,
      installments: [
        ...makeSampleLoan().installments,
        {
          id: 'inst-3',
          loanId: 'loan-1',
          installmentNumber: 3,
          dueDate: '2027-01-05',
          principalAmount: 500000,
          charges: { 'col-int': 40000, 'col-seg': 0 },
          paidPrincipal: 0,
          pendingPrincipal: 500000,
          paidCharges: { 'col-int': 0, 'col-seg': 0 },
          pendingCharges: { 'col-int': 40000, 'col-seg': 0 },
          scheduledTotal: 540000,
          paidTotal: 0,
          pendingTotal: 540000,
          status: 'PENDING',
          isOverdue: false,
          allocations: [],
        },
      ],
    });

    (api.loans.get as jest.Mock).mockResolvedValue(multiPendingLoan);
    (api.accounts.summary as jest.Mock).mockResolvedValue(sampleAccounts);

    const { unmount } = render(<LoanDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('#3')).toBeInTheDocument();
    });

    // Only 1 inline 'Pagar' row button (#2), while #3 renders 'En espera'
    expect(screen.getAllByRole('button', { name: 'Pagar' })).toHaveLength(1);
    expect(screen.getByText('En espera')).toBeInTheDocument();
    unmount();

    // PayLoanInstallmentModal: no markInstallmentSettled checkbox, blocks overpayment with CTA, allows partial + extra charge
    (api.loans.payInstallment as jest.Mock).mockResolvedValue(multiPendingLoan);
    render(
      <PayLoanInstallmentModal
        isOpen={true}
        onClose={jest.fn()}
        loan={multiPendingLoan}
        installment={multiPendingLoan.installments[1]}
        accounts={sampleAccounts}
        onSuccess={jest.fn()}
      />,
    );

    expect(screen.queryByLabelText(/Dar cuota/i)).not.toBeInTheDocument();

    const capInput = screen.getByLabelText(/Capital \(₲\)/i);
    fireEvent.change(capInput, { target: { value: '600000' } });

    expect(
      screen.getByText(/El capital ingresado supera el pendiente de la cuota #2/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Ir a Adelantar capital/i })).toHaveAttribute(
      'href',
      '/loans/loan-1/edit?intent=prepay',
    );
    expect(screen.getByRole('button', { name: 'Confirmar pago' })).toBeDisabled();

    // Enter partial principal (< pendingPrincipal) + one-off extra charge
    fireEvent.change(capInput, { target: { value: '495000' } });
    expect(screen.getByText(/Se registrará como abono parcial/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar pago' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: /Agregar cargo/i }));
    fireEvent.change(screen.getByLabelText('Concepto cargo puntual 1'), {
      target: { value: 'Mora diaria' },
    });
    fireEvent.change(screen.getByLabelText('Monto cargo puntual 1'), {
      target: { value: '15000' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => {
      expect(api.loans.payInstallment).toHaveBeenCalledTimes(1);
    });
    const [, submittedPayload] = (api.loans.payInstallment as jest.Mock).mock.calls[0];
    expect(submittedPayload).toEqual(
      expect.objectContaining({
        allocatedPrincipal: 495000,
        extraCharges: [
          {
            label: 'Mora diaria',
            expenseAccountId: 'acc-int',
            amount: 15000,
          },
        ],
      }),
    );
    expect(submittedPayload).not.toHaveProperty('markInstallmentSettled');
  });

  test('enforces LIFO delete UI on LoanDetailPage and DeleteLoanPaymentModal without radio buttons', async () => {
    const lifoLoan = makeSampleLoan({
      totalInstallmentsCount: 3,
      pendingInstallmentsCount: 2,
      installments: [
        makeSampleLoan().installments[0],
        {
          ...makeSampleLoan().installments[1],
          paidPrincipal: 200000,
          pendingPrincipal: 300000,
          paidTotal: 200000,
          pendingTotal: 360000,
          status: 'PARTIAL',
          allocations: [
            {
              id: 'alloc-2-old',
              installmentId: 'inst-2',
              transactionId: 'tx-pay-2',
              principalJournalEntryId: 'je-2',
              allocatedPrincipal: 100000,
              allocatedCharges: {},
              totalAmount: 100000,
              paidAt: '2026-12-01',
              paymentAccountId: 'acc-bank',
              paymentAccountName: 'Banco Itaú',
              createdAt: '2026-12-01T10:00:00Z',
            },
          ],
        },
        {
          id: 'inst-3',
          loanId: 'loan-1',
          installmentNumber: 3,
          dueDate: '2027-01-05',
          principalAmount: 500000,
          charges: { 'col-int': 40000, 'col-seg': 0 },
          paidPrincipal: 0,
          pendingPrincipal: 500000,
          paidCharges: { 'col-int': 0, 'col-seg': 0 },
          pendingCharges: { 'col-int': 40000, 'col-seg': 0 },
          scheduledTotal: 540000,
          paidTotal: 0,
          pendingTotal: 540000,
          status: 'PENDING',
          isOverdue: false,
          allocations: [],
        },
      ],
    });

    (api.loans.get as jest.Mock).mockResolvedValue(lifoLoan);
    (api.accounts.summary as jest.Mock).mockResolvedValue({ accounts: sampleAccounts });

    const { unmount } = render(<LoanDetailPage />);
    await waitFor(() => {
      expect(screen.getByText('#2')).toBeInTheDocument();
    });

    // Switch to 'Todas' tab so #1 (PAID) and #2 (PARTIAL) are both rendered
    fireEvent.click(screen.getByRole('button', { name: 'Todas (3)' }));

    const row1 = screen.getByText('#1').closest('tr')!;
    const row2 = screen.getByText('#2').closest('tr')!;
    const row1DeleteBtn = within(row1).getByRole('button', { name: 'Eliminar pago' });
    const row2DeleteBtn = within(row2).getByRole('button', { name: 'Eliminar pago' });

    expect(row1DeleteBtn).toBeDisabled();
    expect(row1DeleteBtn).toHaveAttribute('title', 'Eliminá primero el pago de la cuota #2');
    expect(row2DeleteBtn).toBeEnabled();
    unmount();

    // DeleteLoanPaymentModal with 2 partial allocations deletes latest by createdAt (even when paidAt is retroactive) without radio buttons
    const multiAllocInstallment = {
      ...lifoLoan.installments[1],
      allocations: [
        {
          id: 'alloc-new',
          installmentId: 'inst-2',
          transactionId: 'tx-pay-3',
          principalJournalEntryId: 'je-3',
          allocatedPrincipal: 100000,
          allocatedCharges: {},
          totalAmount: 100000,
          paidAt: '2026-11-28',
          paymentAccountId: 'acc-bank',
          paymentAccountName: 'Banco Itaú',
          createdAt: '2026-12-03T12:00:00Z',
        },
        {
          id: 'alloc-old',
          installmentId: 'inst-2',
          transactionId: 'tx-pay-2',
          principalJournalEntryId: 'je-2',
          allocatedPrincipal: 100000,
          allocatedCharges: {},
          totalAmount: 100000,
          paidAt: '2026-12-01',
          paymentAccountId: 'acc-bank',
          paymentAccountName: 'Banco Itaú',
          createdAt: '2026-12-01T10:00:00Z',
        },
      ],
    };

    (api.loans.deleteAllocation as jest.Mock).mockResolvedValue(lifoLoan);
    render(
      <DeleteLoanPaymentModal
        isOpen={true}
        onClose={jest.fn()}
        loan={lifoLoan}
        installment={multiAllocInstallment}
        onSuccess={jest.fn()}
      />,
    );

    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(
      screen.getByText(
        /Esta cuota tiene 2 pagos registrados\. Se eliminará el más reciente; luego podrás eliminar los anteriores en orden inverso\./i,
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Eliminar pago' }));
    await waitFor(() => {
      expect(api.loans.deleteAllocation).toHaveBeenCalledWith('alloc-new');
    });
  });

  test('PayLoanInstallmentModal hides zero-pending custom charges completely until "+ Agregar cargo" is opened, and lets user add/remove N charges', async () => {
    const customColsLoan = makeSampleLoan({
      chargeColumns: [
        {
          id: 'col-int',
          name: 'Interés',
          expenseAccountId: 'acc-int',
          expenseAccountName: 'Intereses y Cargos Financieros',
          isActive: true,
          sortOrder: 0,
          hasAllocations: true,
        },
        {
          id: 'col-seg',
          name: 'Seguro de Vida',
          expenseAccountId: 'acc-seg',
          expenseAccountName: 'Seguros',
          isActive: true,
          sortOrder: 1,
          hasAllocations: false,
        },
        {
          id: 'col-iva',
          name: 'IVA',
          expenseAccountId: 'acc-int',
          expenseAccountName: 'Intereses y Cargos Financieros',
          isActive: true,
          sortOrder: 2,
          hasAllocations: false,
        },
        {
          id: 'col-adm',
          name: 'Gastos Adm.',
          expenseAccountId: 'acc-int',
          expenseAccountName: 'Intereses y Cargos Financieros',
          isActive: true,
          sortOrder: 3,
          hasAllocations: false,
        },
      ],
      installments: [
        makeSampleLoan().installments[0],
        {
          ...makeSampleLoan().installments[1],
          principalAmount: 1759953,
          pendingPrincipal: 1759953,
          charges: { 'col-int': 101250, 'col-seg': 0, 'col-iva': 10125, 'col-adm': 0 },
          pendingCharges: { 'col-int': 101250, 'col-seg': 0, 'col-iva': 10125, 'col-adm': 0 },
          scheduledTotal: 1871328,
          pendingTotal: 1871328,
        },
      ],
    });

    (api.loans.payInstallment as jest.Mock).mockResolvedValue(customColsLoan);

    render(
      <PayLoanInstallmentModal
        isOpen={true}
        onClose={jest.fn()}
        loan={customColsLoan}
        installment={customColsLoan.installments[1]}
        accounts={sampleAccounts}
        onSuccess={jest.fn()}
      />,
    );

    // Active non-zero charges (Interés, IVA) are present in the breakdown table
    expect(screen.getByTestId('plan-charge-row-col-int')).toBeInTheDocument();
    expect(screen.getByTestId('plan-charge-row-col-iva')).toBeInTheDocument();

    // Zero-pending charges (Seguro de Vida, Gastos Adm.) are completely hidden on open (no hardcoded pills)
    expect(screen.queryByTestId('plan-charge-row-col-seg')).not.toBeInTheDocument();
    expect(screen.queryByText(/Seguro de Vida/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Gastos Adm\./i)).not.toBeInTheDocument();

    // Journal preview is intentionally omitted so non-accountant users aren't overwhelmed
    expect(screen.queryByText(/Asiento en Libro Diario/i)).not.toBeInTheDocument();

    // Open unified '+ Agregar cargo' menu and add Seguro de Vida
    fireEvent.click(screen.getByRole('button', { name: /Agregar cargo/i }));
    const addMenu = screen.getByTestId('add-charge-menu');
    expect(within(addMenu).getByText(/Nuevo cargo puntual/i)).toBeInTheDocument();
    fireEvent.click(within(addMenu).getByRole('button', { name: /Seguro de Vida/i }));

    const segInput = screen.getByLabelText('Seguro de Vida (₲)');
    fireEvent.change(segInput, { target: { value: '25000' } });

    // Remove IVA via 'x' button -> removed from table and returns to '+ Agregar cargo' menu
    fireEvent.click(screen.getByRole('button', { name: 'Quitar IVA' }));
    expect(screen.queryByTestId('plan-charge-row-col-iva')).not.toBeInTheDocument();

    // Confirm submits only included non-zero charges
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pago' }));
    await waitFor(() => {
      expect(api.loans.payInstallment).toHaveBeenCalledWith(
        'inst-2',
        expect.objectContaining({
          allocatedPrincipal: 1759953,
          allocatedCharges: {
            'col-int': 101250,
            'col-seg': 25000,
          },
        }),
      );
    });
  });
});
