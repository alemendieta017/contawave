import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import { SettleCommitmentInstallmentUseCase } from '@/commitments/application/use-cases/settle-commitment-installment.use-case';
import { Commitment, CommitmentInstallment } from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('SettleCommitmentInstallmentUseCase', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const arAccountId = '22222222-2222-4222-8222-222222222222';
  const cashAccountId = '77777777-7777-4777-8777-777777777777';
  const nonCashAssetId = '88888888-8888-4888-8888-888888888888';

  it('settles full and partial installments and updates remainder dueDate', async () => {
    const postDoubleEntryMock = jest.fn().mockResolvedValue({
      transaction: { id: 'tx-set-1' },
      debitEntry: { id: 'je-cash' },
      creditEntry: { id: 'je-ar' },
    });

    const installment = new CommitmentInstallment('inst-1', 'com-1', 1, '2026-08-20', 1000, []);
    const commitment = new Commitment(
      'com-1',
      userId,
      contactId,
      'INFLOW',
      'CATEGORY',
      'Venta crédito',
      null,
      1000,
      'cat-1',
      null,
      arAccountId,
      'tx-init-1',
      new Date(),
      [installment],
      'Cliente A',
    );

    const commitmentRepoMock = {
      findInstallmentByIdWithDetails: jest.fn(async () => ({ installment, commitment })),
      createSettlement: jest.fn(async (input) => ({ id: 'set-1', ...input })),
      updateInstallmentDueDate: jest.fn().mockResolvedValue(undefined),
      saveInstallment: jest.fn(),
    } as unknown as CommitmentRepository;

    const accountRepoMock = {
      findById: jest.fn(async (id: string) => {
        if (id === cashAccountId) {
          return new Account(cashAccountId, userId, 'Caja', 'ASSET', 'cur-1', null, 'ACTIVE', true);
        }
        if (id === nonCashAssetId) {
          return new Account(
            nonCashAssetId,
            userId,
            'Vehículo',
            'ASSET',
            'cur-1',
            null,
            'ACTIVE',
            false,
          );
        }
        return null;
      }),
    } as unknown as AccountRepository;

    const settleUseCase = new SettleCommitmentInstallmentUseCase(
      {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager,
      commitmentRepoMock,
      accountRepoMock,
      { postDoubleEntry: postDoubleEntryMock } as unknown as SystemAccountService,
      { getById: jest.fn().mockResolvedValue({ id: 'com-1' }) } as unknown as GetCommitmentsUseCase,
    );

    await settleUseCase.execute(userId, 'inst-1', {
      amount: 400,
      cashAccountId,
      settledAt: '2026-08-15',
      newDueDateForRemainder: '2026-09-15',
    });

    expect(postDoubleEntryMock).toHaveBeenCalledWith(userId, {
      accountingDate: '2026-08-15',
      description: 'Cobro cuota #1 · Cliente A — Venta crédito',
      debitAccountId: cashAccountId,
      creditAccountId: arAccountId,
      amountBase: 400,
      originModule: 'COMMITMENT',
      originEntityId: 'com-1',
    });
    expect(commitmentRepoMock.updateInstallmentDueDate).toHaveBeenCalledWith(
      'inst-1',
      '2026-09-15',
    );
    expect(commitmentRepoMock.saveInstallment).not.toHaveBeenCalled();

    // Partial settlement setting remainder dueDate to null (open-ended) must use updateInstallmentDueDate without touching settlements
    await settleUseCase.execute(userId, 'inst-1', {
      amount: 100,
      cashAccountId,
      settledAt: '2026-08-16',
      newDueDateForRemainder: null,
    });
    expect(commitmentRepoMock.updateInstallmentDueDate).toHaveBeenCalledWith('inst-1', null);
    expect(commitmentRepoMock.saveInstallment).not.toHaveBeenCalled();

    // Overpayment check
    await expect(
      settleUseCase.execute(userId, 'inst-1', {
        amount: 1500,
        cashAccountId,
        settledAt: '2026-08-15',
      }),
    ).rejects.toThrow(DomainValidationException);

    // Non-cash account check
    await expect(
      settleUseCase.execute(userId, 'inst-1', {
        amount: 400,
        cashAccountId: nonCashAssetId,
        settledAt: '2026-08-15',
      }),
    ).rejects.toThrow(DomainValidationException);
  });
});
