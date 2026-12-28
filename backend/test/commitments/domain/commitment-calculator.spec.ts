import {
  buildCommitmentTransactionDescription,
  buildOriginBadgeText,
  calculateCommitmentDerived,
  calculateInstallmentDerived,
  getTodayIsoDate,
  InstallmentRecordLike,
} from '@/commitments/domain/commitment-calculator';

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
      { dueDate: '2026-09-10', settledAmount: 0, pendingAmount: 1000, status: 'PENDING' },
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
});
