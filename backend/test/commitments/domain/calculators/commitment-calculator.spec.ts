import {
  buildCommitmentTransactionDescription,
  buildOriginBadgeText,
  calculateCommitmentDerived,
  calculateInstallmentDerived,
  computeCommitmentsKpis,
  deriveCommitmentView,
  getTodayIsoDate,
  InstallmentRecordLike,
} from '@/commitments/domain/calculators/commitment-calculator';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
} from '@/commitments/domain/models/commitment.model';
import { CommitmentDto } from '@sistema-contable/shared';

describe('CommitmentCalculator (Anti-Drift Derived States)', () => {
  it('derives PENDING, PARTIAL, PAID, OVERDUE, FORGIVEN and keeps dueDate=null from ever becoming OVERDUE', () => {
    const today = '2026-08-15';

    const sameDayPending = calculateInstallmentDerived(
      {
        id: 'i-today',
        commitmentId: 'c-1',
        installmentNumber: 1,
        amount: 1000,
        dueDate: today,
        settlements: [],
      },
      today,
    );
    expect(sameDayPending.status).toBe('PENDING');

    const pending = calculateInstallmentDerived(
      {
        id: 'i-1',
        commitmentId: 'c-1',
        installmentNumber: 1,
        amount: 1000,
        dueDate: '2026-08-20',
        settlements: [],
      },
      today,
    );
    expect(pending.status).toBe('PENDING');
    expect(pending.pendingAmount).toBe(1000);

    const overdue = calculateInstallmentDerived(
      {
        id: 'i-2',
        commitmentId: 'c-1',
        installmentNumber: 2,
        amount: 1000,
        dueDate: '2026-08-10',
        settlements: [],
      },
      today,
    );
    expect(overdue.status).toBe('OVERDUE');

    const noDatePending = calculateInstallmentDerived(
      {
        id: 'i-3',
        commitmentId: 'c-1',
        installmentNumber: 3,
        amount: 1000,
        dueDate: null,
        settlements: [],
      },
      today,
    );
    expect(noDatePending.status).toBe('PENDING');

    const noDatePartial = calculateInstallmentDerived(
      {
        id: 'i-4',
        commitmentId: 'c-1',
        installmentNumber: 4,
        amount: 1000,
        dueDate: null,
        settlements: [
          {
            id: 's-1',
            installmentId: 'i-4',
            transactionId: 'tx-1',
            journalEntryId: 'je-1',
            settlementType: 'CASH',
            amount: 400,
            settledAt: '2026-08-10',
          },
        ],
      },
      today,
    );
    expect(noDatePartial.status).toBe('PARTIAL');
    expect(noDatePartial.settledAmount).toBe(400);
    expect(noDatePartial.pendingAmount).toBe(600);

    const forgiven = calculateInstallmentDerived(
      {
        id: 'i-5',
        commitmentId: 'c-1',
        installmentNumber: 5,
        amount: 1000,
        dueDate: '2026-08-01',
        settlements: [
          {
            id: 's-2',
            installmentId: 'i-5',
            transactionId: 'tx-2',
            journalEntryId: 'je-2',
            settlementType: 'FORGIVEN',
            amount: 1000,
            settledAt: '2026-08-12',
          },
        ],
      },
      today,
    );
    expect(forgiven.status).toBe('PAID');
    expect(forgiven.settledAmount).toBe(1000);
    expect(forgiven.pendingAmount).toBe(0);
    expect(forgiven.activeSettlements[0].settlementType).toBe('FORGIVEN');

    // Once a settlement is physically deleted, installment returns to PENDING cleanly
    const afterDelete = calculateInstallmentDerived(
      {
        id: 'i-6',
        commitmentId: 'c-1',
        installmentNumber: 6,
        amount: 1000,
        dueDate: '2026-08-25',
        settlements: [],
      } as InstallmentRecordLike,
      today,
    );
    expect(afterDelete.status).toBe('PENDING');
    expect(afterDelete.pendingAmount).toBe(1000);
  });

  it('computes aggregate commitment state and human origin badge text', () => {
    const agg = calculateCommitmentDerived(1500, [
      { dueDate: '2026-08-10', settledAmount: 0, pendingAmount: 500, status: 'OVERDUE' },
      { dueDate: null, settledAmount: 200, pendingAmount: 800, status: 'PARTIAL' },
    ]);
    expect(agg.totalAmount).toBe(1500);
    expect(agg.settledAmount).toBe(200);
    expect(agg.pendingAmount).toBe(1300);
    expect(agg.status).toBe('OVERDUE');
    expect(agg.hasNoDateInstallments).toBe(true);
    expect(agg.nextDueDate).toBe('2026-08-10');

    expect(buildOriginBadgeText('CATEGORY', 'Honorarios', null)).toBe('Honorarios');
    expect(buildOriginBadgeText('CASH_TRANSFER', null, 'Banco Itaú')).toBe(
      'Préstamo de dinero · Banco Itaú',
    );
    expect(buildOriginBadgeText('CAPITAL_ADJUSTMENT', null, null)).toBe('Ajuste patrimonial');
    expect(buildOriginBadgeText('CATEGORY', null, null)).toBe('Categoría');
    expect(buildOriginBadgeText('CASH_TRANSFER', null, null)).toBe('Préstamo de dinero');
  });

  it('builds commitment descriptions and derives PAID, PARTIAL, and PENDING aggregate states', () => {
    expect(buildCommitmentTransactionDescription('INFLOW', 'Juan', ' Préstamo ')).toBe(
      '[Cuentas por cobrar] Juan — Préstamo',
    );
    expect(buildCommitmentTransactionDescription('OUTFLOW', 'Proveedor', 'Factura 1')).toBe(
      '[Cuentas por pagar] Proveedor — Factura 1',
    );

    const paid = calculateCommitmentDerived(1000, [
      { dueDate: '2026-08-10', settledAmount: 1000, pendingAmount: 0, status: 'PAID' },
    ]);
    expect(paid.status).toBe('PAID');
    expect(paid.nextDueDate).toBeNull();

    const partial = calculateCommitmentDerived(1000, [
      { dueDate: null, settledAmount: 300, pendingAmount: 700, status: 'PARTIAL' },
    ]);
    expect(partial.status).toBe('PARTIAL');
    expect(partial.nextDueDate).toBeNull();

    const pending = calculateCommitmentDerived(1000, [
      { dueDate: '2026-09-15', settledAmount: 0, pendingAmount: 500, status: 'PENDING' },
      { dueDate: '2026-09-10', settledAmount: 0, pendingAmount: 500, status: 'PENDING' },
    ]);
    expect(pending.status).toBe('PENDING');
    expect(pending.nextDueDate).toBe('2026-09-10');

    expect(getTodayIsoDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('uses timezoneOffset in getTodayIsoDate so late-night local users keep today as PENDING instead of UTC tomorrow', () => {
    jest.useFakeTimers();
    try {
      // 2026-11-15 22:32:00 UTC-3 === 2026-11-16 01:32:00 UTC
      jest.setSystemTime(new Date('2026-11-16T01:32:00.000Z'));
      const todayLocal = getTodayIsoDate(180);
      expect(todayLocal).toBe('2026-11-15');

      const instToday = calculateInstallmentDerived(
        {
          id: 'i-nov15',
          commitmentId: 'c-nov15',
          installmentNumber: 1,
          amount: 500000,
          dueDate: '2026-11-15',
          settlements: [],
        },
        todayLocal,
      );
      expect(instToday.status).toBe('PENDING');

      // Next day (2026-11-16 local) it becomes OVERDUE
      jest.setSystemTime(new Date('2026-11-16T03:05:00.000Z'));
      expect(getTodayIsoDate(180)).toBe('2026-11-16');
      const instNextDay = calculateInstallmentDerived(
        {
          id: 'i-nov15',
          commitmentId: 'c-nov15',
          installmentNumber: 1,
          amount: 500000,
          dueDate: '2026-11-15',
          settlements: [],
        },
        getTodayIsoDate(180),
      );
      expect(instNextDay.status).toBe('OVERDUE');
    } finally {
      jest.useRealTimers();
    }
  });

  describe('deriveCommitmentView', () => {
    it('sorts installments and settlements, masks non-CASH accounts, and derives aggregate fields', () => {
      const commitment = new Commitment(
        'com-1',
        'user-1',
        'contact-1',
        'OUTFLOW',
        'CATEGORY',
        'Compra equipo',
        'Nota interna',
        1000,
        'cat-1',
        null,
        'ctrl-ap',
        'tx-init',
        new Date('2026-08-01T10:00:00.000Z'),
        [
          new CommitmentInstallment('inst-2', 'com-1', 2, null, 600, []),
          new CommitmentInstallment('inst-1', 'com-1', 1, '2026-08-10', 400, [
            new CommitmentSettlement(
              'set-2',
              'inst-1',
              'tx-s2',
              'je-s2',
              'FORGIVEN',
              150,
              '2026-08-12',
              new Date('2026-08-12T08:00:00.000Z'),
              'cash-should-hide',
              'Caja Oculta',
            ),
            new CommitmentSettlement(
              'set-1',
              'inst-1',
              'tx-s1',
              'je-s1',
              'CASH',
              100,
              '2026-08-09',
              new Date('2026-08-09T08:00:00.000Z'),
              'cash-1',
              'Banco Itaú',
            ),
          ]),
        ],
        'Proveedor S.A.',
        'Equipos',
        null,
        'Cuentas por Pagar',
      );

      const view = deriveCommitmentView(commitment, '2026-08-15');

      expect(view.originBadgeText).toBe('Equipos');
      expect(view.totalAmount).toBe(1000);
      expect(view.settledAmount).toBe(250);
      expect(view.pendingAmount).toBe(750);
      expect(view.status).toBe('OVERDUE');
      expect(view.hasNoDateInstallments).toBe(true);
      expect(view.nextDueDate).toBe('2026-08-10');
      expect(view.installments.map((i) => i.installment.installmentNumber)).toEqual([1, 2]);
      expect(view.installments[0].settlements.map((s) => s.settlement.id)).toEqual([
        'set-1',
        'set-2',
      ]);
      expect(view.installments[0].settlements[0].cashAccountId).toBe('cash-1');
      expect(view.installments[0].settlements[1].cashAccountId).toBeNull();
      expect(view.installments[0].settlements[1].cashAccountName).toBeNull();
    });
  });

  describe('computeCommitmentsKpis', () => {
    it('aggregates receivable/payable totals, overdue & no-date counts, and earliest payable due date', () => {
      const inflow = {
        direction: 'INFLOW',
        pendingAmount: 1000,
        installments: [
          { pendingAmount: 500, dueDate: '2026-08-05', status: 'OVERDUE' },
          { pendingAmount: 500, dueDate: null, status: 'PARTIAL' },
        ],
      } as CommitmentDto;

      const outflow = {
        direction: 'OUTFLOW',
        pendingAmount: 600,
        installments: [
          { pendingAmount: 0, dueDate: '2026-08-01', status: 'PAID' },
          { pendingAmount: 200, dueDate: '2026-08-25', status: 'PENDING' },
          { pendingAmount: 400, dueDate: '2026-08-10', status: 'OVERDUE' },
        ],
      } as CommitmentDto;

      expect(computeCommitmentsKpis([inflow, outflow])).toEqual({
        receivableTotal: 1000,
        payableTotal: 600,
        netBalance: 400,
        receivableInstallmentsCount: 2,
        overdueReceivableCount: 1,
        overduePayableCount: 1,
        noDateCount: 1,
        payableInstallmentsCount: 2,
        nextPayableDueDate: '2026-08-10',
      });
    });

    it('returns zeroed KPIs and null nextPayableDueDate when list is empty', () => {
      expect(computeCommitmentsKpis([])).toEqual({
        receivableTotal: 0,
        payableTotal: 0,
        netBalance: 0,
        receivableInstallmentsCount: 0,
        overdueReceivableCount: 0,
        overduePayableCount: 0,
        noDateCount: 0,
        payableInstallmentsCount: 0,
        nextPayableDueDate: null,
      });
    });
  });
});
