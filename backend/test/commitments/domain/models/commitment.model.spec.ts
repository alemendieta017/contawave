import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
  Contact,
  ScheduledCommitmentInstallment,
} from '@/commitments/domain/models/commitment.model';

describe('Commitment Domain Models', () => {
  it('constructs Contact with default notes and createdAt', () => {
    const contact = new Contact('contact-1', 'user-1', 'Acme Corp');

    expect(contact.id).toBe('contact-1');
    expect(contact.userId).toBe('user-1');
    expect(contact.name).toBe('Acme Corp');
    expect(contact.notes).toBeNull();
    expect(contact.createdAt).toBeInstanceOf(Date);

    const createdAt = new Date('2026-08-01T10:00:00.000Z');
    const withNotes = new Contact('contact-2', 'user-1', 'Beta LLC', 'VIP supplier', createdAt);
    expect(withNotes.notes).toBe('VIP supplier');
    expect(withNotes.createdAt).toBe(createdAt);
  });

  it('constructs CommitmentSettlement with optional cash account metadata', () => {
    const createdAt = new Date('2026-08-10T12:00:00.000Z');
    const cashSettlement = new CommitmentSettlement(
      'set-1',
      'inst-1',
      'tx-1',
      'je-1',
      'CASH',
      250000,
      '2026-08-10',
      createdAt,
      'cash-1',
      'Banco Itaú',
    );

    expect(cashSettlement.settlementType).toBe('CASH');
    expect(cashSettlement.amount).toBe(250000);
    expect(cashSettlement.cashAccountId).toBe('cash-1');
    expect(cashSettlement.cashAccountName).toBe('Banco Itaú');

    const forgiven = new CommitmentSettlement(
      'set-2',
      'inst-1',
      'tx-2',
      'je-2',
      'FORGIVEN',
      50000,
      '2026-08-12',
    );
    expect(forgiven.createdAt).toBeInstanceOf(Date);
    expect(forgiven.cashAccountId).toBeNull();
    expect(forgiven.cashAccountName).toBeNull();
  });

  it('constructs CommitmentInstallment and Commitment with defaults and full relations', () => {
    const settlement = new CommitmentSettlement(
      'set-1',
      'inst-1',
      'tx-1',
      'je-1',
      'CASH',
      100000,
      '2026-09-01',
    );
    const installment = new CommitmentInstallment('inst-1', 'com-1', 1, '2026-09-05', 300000, [
      settlement,
    ]);
    const noDateInstallment = new CommitmentInstallment('inst-2', 'com-1', 2, null, 200000);

    expect(installment.settlements).toHaveLength(1);
    expect(noDateInstallment.dueDate).toBeNull();
    expect(noDateInstallment.settlements).toEqual([]);

    const minimal = new Commitment(
      'com-1',
      'user-1',
      'contact-1',
      'INFLOW',
      'CATEGORY',
      'Consultoría',
      null,
      500000,
      'cat-1',
      null,
      'ctrl-ar',
      'tx-init',
    );
    expect(minimal.createdAt).toBeInstanceOf(Date);
    expect(minimal.installments).toEqual([]);
    expect(minimal.contactName).toBe('Contacto');
    expect(minimal.categoryAccountName).toBeNull();
    expect(minimal.cashAccountName).toBeNull();
    expect(minimal.controlAccountName).toBe('Cuenta de Control');
    expect(minimal.initialTransaction).toBeNull();

    const scheduled: ScheduledCommitmentInstallment = {
      id: installment.id,
      commitmentId: installment.commitmentId,
      installmentNumber: installment.installmentNumber,
      dueDate: installment.dueDate,
      amount: installment.amount,
      settlements: installment.settlements,
      commitmentDirection: minimal.direction,
      commitmentDescription: minimal.description,
      commitmentCategoryAccountId: minimal.categoryAccountId,
      commitmentControlAccountId: minimal.controlAccountId,
      commitmentContactId: minimal.contactId,
      commitmentContactName: minimal.contactName,
    };
    expect(scheduled.commitmentControlAccountId).toBe('ctrl-ar');
  });
});
