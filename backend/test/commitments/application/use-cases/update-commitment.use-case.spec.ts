import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import { UpdateCommitmentUseCase } from '@/commitments/application/use-cases/update-commitment.use-case';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
  Contact,
} from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { ContactRepository } from '@/commitments/domain/repositories/contact.repository';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('UpdateCommitmentUseCase', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const newContactId = '99999999-9999-4999-8999-999999999999';
  const arAccountId = '22222222-2222-4222-8222-222222222222';
  const incomeCatId = '55555555-5555-4555-8555-555555555555';
  const cashAccountId = '77777777-7777-4777-8777-777777777777';

  it('blocks origin change when settled > 0, allows metadata edit, and rebuilds tx when unsettled', async () => {
    const rebuildSpy = jest.fn().mockResolvedValue(undefined);
    const savedCommitments: Commitment[] = [];
    const updateInitialDescSpy = jest.fn().mockResolvedValue(undefined);

    const buildCommitment = (settledAmount: number): Commitment => {
      const settlements =
        settledAmount > 0
          ? [
              new CommitmentSettlement(
                'set-upd',
                'inst-upd-1',
                'tx-set',
                'je-set',
                'CASH',
                settledAmount,
                '2026-08-20',
              ),
            ]
          : [];
      return new Commitment(
        'com-upd',
        userId,
        contactId,
        'INFLOW',
        'CATEGORY',
        'Servicio original',
        null,
        1000,
        incomeCatId,
        null,
        arAccountId,
        'tx-init-upd',
        new Date(),
        [new CommitmentInstallment('inst-upd-1', 'com-upd', 1, '2026-09-01', 1000, settlements)],
        'Cliente A',
        null,
        null,
        'Cuentas por Cobrar',
        {
          id: 'tx-init-upd',
          accountingDate: '2026-08-01',
          description: 'Desc inicial',
          entries: [],
        },
      );
    };

    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const contactRepoMock = {
      findById: jest.fn(async (id: string) =>
        id === newContactId ? new Contact(newContactId, userId, 'Cliente Nuevo', null) : null,
      ),
    } as unknown as ContactRepository;

    const accountRepoMock = {
      findById: jest.fn(async (id: string) =>
        id === cashAccountId
          ? new Account(
              cashAccountId,
              userId,
              'Banco Principal',
              'ASSET',
              'cur-1',
              null,
              'ACTIVE',
              true,
            )
          : null,
      ),
    } as unknown as AccountRepository;

    const buildUseCase = (settledAmount: number) => {
      const commitmentRepoMock = {
        findByIdWithDetails: jest.fn(async () => buildCommitment(settledAmount)),
        saveCommitment: jest.fn(async (c: Commitment) => {
          savedCommitments.push(c);
          return c;
        }),
        updateInitialTransactionDescription: updateInitialDescSpy,
      } as unknown as CommitmentRepository;

      return new UpdateCommitmentUseCase(
        txManagerMock,
        commitmentRepoMock,
        contactRepoMock,
        accountRepoMock,
        { rebuildTransactionEntries: rebuildSpy } as unknown as SystemAccountService,
        {
          getById: jest.fn().mockResolvedValue({ id: 'com-upd' }),
        } as unknown as GetCommitmentsUseCase,
      );
    };

    const settledUpdateUseCase = buildUseCase(400);

    // Cannot change originType when settled > 0
    await expect(
      settledUpdateUseCase.execute(userId, 'com-upd', {
        originType: 'CASH_TRANSFER',
        cashAccountId,
      }),
    ).rejects.toThrow(DomainValidationException);
    expect(rebuildSpy).not.toHaveBeenCalled();

    // Can still edit metadata (contactId/description/notes) when settled > 0
    await settledUpdateUseCase.execute(userId, 'com-upd', {
      contactId: newContactId,
      description: 'Servicio renombrado',
      notes: 'Nota actualizada',
    });
    const savedSettled = savedCommitments.find((c) => c.description === 'Servicio renombrado');
    expect(savedSettled?.contactId).toBe(newContactId);
    expect(savedSettled?.contactName).toBe('Cliente Nuevo');
    expect(updateInitialDescSpy).toHaveBeenCalledWith(
      'tx-init-upd',
      userId,
      '[Cuentas por cobrar] Cliente Nuevo — Servicio renombrado',
    );

    // Can change originType when settled === 0 and rebuilds initial transaction
    const unsettledUpdateUseCase = buildUseCase(0);
    await unsettledUpdateUseCase.execute(userId, 'com-upd', {
      originType: 'CASH_TRANSFER',
      cashAccountId,
    });
    expect(rebuildSpy).toHaveBeenCalledWith(
      userId,
      'tx-init-upd',
      [
        { accountId: arAccountId, entryType: 'DEBIT', amountBase: 1000 },
        { accountId: cashAccountId, entryType: 'CREDIT', amountBase: 1000 },
      ],
      '[Cuentas por cobrar] Cliente A — Servicio original',
    );
  });
});
