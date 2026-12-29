import { mapCommitmentToDto } from '@/commitments/application/mappers/commitment.mapper';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
} from '@/commitments/domain/models/commitment.model';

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
      expect(dto.initialTransaction?.entries[0].amount).toBeCloseTo(1000.1235, 5);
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
});
