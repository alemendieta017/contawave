import { CommitmentCashFlowAdapter } from '@/commitments/application/adapters/commitment-cash-flow.adapter';
import {
  CommitmentSettlement,
  ScheduledCommitmentInstallment,
} from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';

describe('CommitmentCashFlowAdapter', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const apAccountId = '33333333-3333-4333-8333-333333333333';
  const expenseCatId = '66666666-6666-4666-8666-666666666666';

  it('projects dated pending/overdue installments and skips fully settled or dateless ones', async () => {
    const records: ScheduledCommitmentInstallment[] = [
      {
        id: 'i-dated',
        commitmentId: 'c-1',
        installmentNumber: 1,
        dueDate: '2026-08-25',
        amount: 3000,
        settlements: [],
        commitmentDirection: 'OUTFLOW',
        commitmentDescription: 'Factura nube',
        commitmentCategoryAccountId: expenseCatId,
        commitmentControlAccountId: apAccountId,
        commitmentContactId: contactId,
        commitmentContactName: 'Proveedor IT',
      },
      {
        id: 'i-nodate',
        commitmentId: 'c-2',
        installmentNumber: 1,
        dueDate: null,
        amount: 9999,
        settlements: [],
        commitmentDirection: 'OUTFLOW',
        commitmentDescription: 'Sin fecha',
        commitmentCategoryAccountId: expenseCatId,
        commitmentControlAccountId: apAccountId,
        commitmentContactId: contactId,
        commitmentContactName: 'Sin Fecha',
      },
      {
        id: 'i-paid',
        commitmentId: 'c-3',
        installmentNumber: 1,
        dueDate: '2026-08-20',
        amount: 1000,
        settlements: [
          new CommitmentSettlement('s-1', 'i-paid', 'tx-1', 'je-1', 'CASH', 1000, '2026-08-18'),
        ],
        commitmentDirection: 'OUTFLOW',
        commitmentDescription: 'Saldado',
        commitmentCategoryAccountId: expenseCatId,
        commitmentControlAccountId: apAccountId,
        commitmentContactId: contactId,
        commitmentContactName: 'Proveedor X',
      },
    ];

    const commitmentRepoMock = {
      findScheduledInstallments: jest.fn().mockResolvedValue(records),
    } as unknown as CommitmentRepository;

    const adapter = new CommitmentCashFlowAdapter(commitmentRepoMock);
    const scheduled = await adapter.getScheduledCashFlowItems(userId, '2026-08-01', '2026-08-31');

    expect(commitmentRepoMock.findScheduledInstallments).toHaveBeenCalledWith(
      userId,
      '2026-08-01',
      '2026-08-31',
    );
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0]).toMatchObject({
      sourceId: 'i-dated',
      categoryAccountId: expenseCatId,
      amount: 3000,
      direction: 'OUTFLOW',
      label: 'Proveedor IT — Factura nube (Cuota 1)',
    });
  });
});
