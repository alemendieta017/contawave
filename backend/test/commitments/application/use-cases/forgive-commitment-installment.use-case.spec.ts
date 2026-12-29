import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { ForgiveCommitmentInstallmentUseCase } from '@/commitments/application/use-cases/forgive-commitment-installment.use-case';
import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
} from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('ForgiveCommitmentInstallmentUseCase', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const arAccountId = '22222222-2222-4222-8222-222222222222';
  const incomeCatId = '55555555-5555-4555-8555-555555555555';
  const cashAccountId = '77777777-7777-4777-8777-777777777777';

  it('forgives pending balance by reversing origin category without hitting cash', async () => {
    const postDoubleEntryMock = jest.fn().mockResolvedValue({
      transaction: { id: 'tx-forgive' },
      debitEntry: { id: 'je-adj' },
      creditEntry: { id: 'je-ctrl' },
    });

    const installment = new CommitmentInstallment('inst-2', 'com-2', 1, '2026-08-10', 500, []);
    const commitment = new Commitment(
      'com-2',
      userId,
      contactId,
      'INFLOW',
      'CATEGORY',
      'Factura incobrable',
      null,
      500,
      incomeCatId,
      null,
      arAccountId,
      'tx-init-2',
      new Date(),
      [installment],
      'Cliente B',
    );

    const savedSettlements: CommitmentSettlement[] = [];
    const commitmentRepoMock = {
      findInstallmentByIdWithDetails: jest.fn(async () => ({ installment, commitment })),
      createSettlement: jest.fn(async (input) => {
        const s = new CommitmentSettlement(
          'set-fg-1',
          input.installmentId,
          input.transactionId,
          input.journalEntryId,
          input.settlementType,
          input.amount,
          input.settledAt,
        );
        savedSettlements.push(s);
        return s;
      }),
    } as unknown as CommitmentRepository;

    const forgiveUseCase = new ForgiveCommitmentInstallmentUseCase(
      {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager,
      commitmentRepoMock,
      { findById: jest.fn() } as unknown as AccountRepository,
      { postDoubleEntry: postDoubleEntryMock } as unknown as SystemAccountService,
      { getById: jest.fn().mockResolvedValue({ id: 'com-2' }) } as unknown as GetCommitmentsUseCase,
    );

    await forgiveUseCase.execute(userId, 'inst-2', {
      settledAt: '2026-08-16',
      reason: 'Acuerdo comercial',
    });

    expect(postDoubleEntryMock).toHaveBeenCalledWith(userId, {
      accountingDate: '2026-08-16',
      description: 'Condonación cuota #1 · Cliente B — Factura incobrable (Acuerdo comercial)',
      debitAccountId: incomeCatId,
      creditAccountId: arAccountId,
      amountBase: 500,
      originModule: 'COMMITMENT',
      originEntityId: 'com-2',
    });
    expect(savedSettlements[0].settlementType).toBe('FORGIVEN');
  });

  it('rejects forgiving against cash/bank or control accounts', async () => {
    const installment = new CommitmentInstallment('inst-fg', 'com-fg', 1, '2026-08-10', 500, []);
    const commitment = new Commitment(
      'com-fg',
      userId,
      contactId,
      'INFLOW',
      'CASH_TRANSFER',
      'Préstamo sin cobro',
      null,
      500,
      null,
      cashAccountId,
      arAccountId,
      'tx-init-fg',
      new Date(),
      [installment],
      'Familiar',
    );

    const commitmentRepoMock = {
      findInstallmentByIdWithDetails: jest.fn(async () => ({ installment, commitment })),
    } as unknown as CommitmentRepository;

    const accountRepoMock = {
      findById: jest.fn(async (id: string) => {
        if (id === cashAccountId) {
          return new Account(
            cashAccountId,
            userId,
            'Caja',
            'ASSET',
            'cur-1',
            null,
            'ACTIVE',
            true,
            null,
            null,
            false,
          );
        }
        if (id === arAccountId) {
          return new Account(
            arAccountId,
            userId,
            'Cuentas por Cobrar',
            'ASSET',
            'cur-1',
            null,
            'ACTIVE',
            false,
            null,
            'ACCOUNTS_RECEIVABLE',
            true,
          );
        }
        return null;
      }),
    } as unknown as AccountRepository;

    const forgiveUseCase = new ForgiveCommitmentInstallmentUseCase(
      {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager,
      commitmentRepoMock,
      accountRepoMock,
      { postDoubleEntry: jest.fn() } as unknown as SystemAccountService,
      { getById: jest.fn() } as unknown as GetCommitmentsUseCase,
    );

    await expect(
      forgiveUseCase.execute(userId, 'inst-fg', { expenseAccountId: cashAccountId }),
    ).rejects.toThrow(DomainValidationException);

    await expect(
      forgiveUseCase.execute(userId, 'inst-fg', { expenseAccountId: arAccountId }),
    ).rejects.toThrow(DomainValidationException);
  });
});
