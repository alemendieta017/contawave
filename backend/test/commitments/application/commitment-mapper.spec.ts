import {
  computeCommitmentsKpis,
  mapCommitmentToDto,
} from '@/commitments/application/commitment-mapper';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
} from '@/commitments/domain/commitment.model';

describe('commitment-mapper', () => {
  describe('mapCommitmentToDto', () => {
    it('sorts installments and settlements, masks cash account for non-CASH settlements, and maps initialTransaction', () => {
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
        {
          id: 'tx-init',
          accountingDate: '2026-08-01',
          description: 'Registro inicial',
          entries: [
            {
              accountId: 'cat-1',
              accountName: 'Equipos',
              entryType: 'DEBIT',
              amount: 1000.12345,
            },
            {
              accountId: 'ctrl-ap',
              accountName: '',
              entryType: 'CREDIT',
              amount: 1000,
            },
          ],
        },
      );

      const dto = mapCommitmentToDto(commitment, '2026-08-15');

      expect(dto.id).toBe('com-1');
      expect(dto.originBadgeText).toBe('Equipos');
      expect(dto.createdAt).toBe('2026-08-01T10:00:00.000Z');
      expect(dto.totalAmount).toBe(1000);
      expect(dto.settledAmount).toBe(250);
      expect(dto.pendingAmount).toBe(750);
      expect(dto.status).toBe('OVERDUE');
      expect(dto.hasNoDateInstallments).toBe(true);
      expect(dto.nextDueDate).toBe('2026-08-10');

      // Installments sorted by installmentNumber ascending
      expect(dto.installments.map((i) => i.installmentNumber)).toEqual([1, 2]);
      expect(dto.installments[0].status).toBe('OVERDUE');
      expect(dto.installments[0].pendingAmount).toBe(150);

      // Settlements sorted by settledAt ascending, cashAccount masked for FORGIVEN
      expect(dto.installments[0].settlements.map((s) => s.id)).toEqual(['set-1', 'set-2']);
      expect(dto.installments[0].settlements[0].cashAccountId).toBe('cash-1');
      expect(dto.installments[0].settlements[0].cashAccountName).toBe('Banco Itaú');
      expect(dto.installments[0].settlements[1].cashAccountId).toBeNull();
      expect(dto.installments[0].settlements[1].cashAccountName).toBeNull();

      // initialTransaction formatted
      expect(dto.initialTransaction?.entries[0].amount).toBe(1000.1235);
      expect(dto.initialTransaction?.entries[1].accountName).toBe('Cuenta');
    });

    it('falls back cleanly when optional names, notes, and initialTransaction are absent', () => {
      const commitment = new Commitment(
        'com-2',
        'user-1',
        'contact-2',
        'INFLOW',
        'CASH_TRANSFER',
        'Préstamo amigo',
        null,
        500,
        null,
        'cash-2',
        'ctrl-ar',
        'tx-2',
        '2026-08-05T00:00:00.000Z' as unknown as Date,
        [new CommitmentInstallment('inst-1', 'com-2', 1, '2026-08-20', 500, [])],
        '',
        null,
        'Caja Chica',
        '',
        null,
      );

      const dto = mapCommitmentToDto(commitment, '2026-08-15');

      expect(dto.contactName).toBe('Contacto');
      expect(dto.controlAccountName).toBe('Cuenta de Control');
      expect(dto.originBadgeText).toBe('Préstamo de dinero · Caja Chica');
      expect(dto.initialTransaction).toBeNull();
      expect(dto.createdAt).toBe('2026-08-05T00:00:00.000Z');
      expect(dto.status).toBe('PENDING');
    });
  });

  describe('computeCommitmentsKpis', () => {
    it('aggregates receivable/payable totals, overdue & no-date counts, and earliest payable due date', () => {
      const inflow = mapCommitmentToDto(
        new Commitment(
          'c-in',
          'u1',
          'ct1',
          'INFLOW',
          'CATEGORY',
          'Cobro',
          null,
          1200,
          'cat-in',
          null,
          'ar',
          'tx-1',
          new Date('2026-08-01T00:00:00Z'),
          [
            new CommitmentInstallment('i1', 'c-in', 1, '2026-08-05', 500, []), // overdue
            new CommitmentInstallment('i2', 'c-in', 2, null, 700, [
              new CommitmentSettlement('s1', 'i2', 'txs1', 'jes1', 'CASH', 200, '2026-08-06'),
            ]), // pending 500, noDate
          ],
        ),
        '2026-08-15',
      );

      const outflow = mapCommitmentToDto(
        new Commitment(
          'c-out',
          'u1',
          'ct2',
          'OUTFLOW',
          'CAPITAL_ADJUSTMENT',
          'Deuda',
          null,
          900,
          null,
          null,
          'ap',
          'tx-2',
          new Date('2026-08-01T00:00:00Z'),
          [
            new CommitmentInstallment('i3', 'c-out', 1, '2026-08-01', 300, [
              new CommitmentSettlement('s2', 'i3', 'txs2', 'jes2', 'CASH', 300, '2026-08-01'),
            ]), // fully paid (ignored)
            new CommitmentInstallment('i4', 'c-out', 2, '2026-08-25', 200, []), // pending
            new CommitmentInstallment('i5', 'c-out', 3, '2026-08-10', 400, []), // overdue
          ],
        ),
        '2026-08-15',
      );

      const kpis = computeCommitmentsKpis([inflow, outflow]);

      expect(kpis).toEqual({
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
