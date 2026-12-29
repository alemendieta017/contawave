import { Test, TestingModule } from '@nestjs/testing';
import { CreateTransactionUseCase } from '@/ledger/application/use-cases/create-transaction.use-case';
import { DeleteTransactionUseCase } from '@/ledger/application/use-cases/delete-transaction.use-case';
import { LedgerQueryPort } from '@/ledger/application/ports/ledger-query.port';
import { UpdateTransactionUseCase } from '@/ledger/application/use-cases/update-transaction.use-case';
import { LedgerController } from '@/ledger/infrastructure/http/ledger.controller';
import { EntityNotFoundException } from '@/shared/domain/exceptions/domain.exception';

describe('LedgerController', () => {
  let controller: LedgerController;
  let createUseCaseMock: { execute: jest.Mock };
  let updateUseCaseMock: { execute: jest.Mock };
  let deleteUseCaseMock: { execute: jest.Mock };
  let ledgerQueryPortMock: jest.Mocked<LedgerQueryPort>;

  const mockUser = { id: 'user-ledger-1' };

  beforeEach(async () => {
    createUseCaseMock = { execute: jest.fn() };
    updateUseCaseMock = { execute: jest.fn() };
    deleteUseCaseMock = { execute: jest.fn() };
    ledgerQueryPortMock = {
      listTransactions: jest.fn(),
      getTransactionById: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [LedgerController],
      providers: [
        { provide: CreateTransactionUseCase, useValue: createUseCaseMock },
        { provide: UpdateTransactionUseCase, useValue: updateUseCaseMock },
        { provide: DeleteTransactionUseCase, useValue: deleteUseCaseMock },
        { provide: LedgerQueryPort, useValue: ledgerQueryPortMock },
      ],
    }).compile();

    controller = module.get<LedgerController>(LedgerController);
  });

  it('list delegates user id and optional date range to LedgerQueryPort', async () => {
    const txs = [{ id: 'tx-1', description: 'Test' }];
    ledgerQueryPortMock.listTransactions.mockResolvedValue(txs as never);

    const result = await controller.list(mockUser, '2026-08-01', '2026-08-31');

    expect(ledgerQueryPortMock.listTransactions).toHaveBeenCalledWith(
      'user-ledger-1',
      '2026-08-01',
      '2026-08-31',
    );
    expect(result).toEqual(txs);
  });

  it('create delegates payload to CreateTransactionUseCase', async () => {
    const dto = {
      accountingDate: '2026-08-15',
      description: 'Compra',
      entries: [
        { accountId: 'acc-1', entryType: 'DEBIT' as const, amount: 100 },
        { accountId: 'acc-2', entryType: 'CREDIT' as const, amount: 100 },
      ],
    };
    createUseCaseMock.execute.mockResolvedValue({ id: 'tx-new', ...dto });

    const result = await controller.create(mockUser, dto);

    expect(createUseCaseMock.execute).toHaveBeenCalledWith('user-ledger-1', dto);
    expect(result).toEqual({ id: 'tx-new', ...dto });
  });

  describe('getOne', () => {
    it('returns transaction view when found', async () => {
      const txView = { id: 'tx-1', description: 'Found' };
      ledgerQueryPortMock.getTransactionById.mockResolvedValue(txView as never);

      const result = await controller.getOne(mockUser, 'tx-1');

      expect(ledgerQueryPortMock.getTransactionById).toHaveBeenCalledWith('user-ledger-1', 'tx-1');
      expect(result).toEqual(txView);
    });

    it('throws EntityNotFoundException when transaction is not found', async () => {
      ledgerQueryPortMock.getTransactionById.mockResolvedValue(null);

      await expect(controller.getOne(mockUser, 'missing-tx')).rejects.toThrow(
        EntityNotFoundException,
      );
    });
  });

  it('update delegates id and dto to UpdateTransactionUseCase', async () => {
    const dto = {
      accountingDate: '2026-08-16',
      description: 'Updated',
      entries: [
        { accountId: 'acc-1', entryType: 'DEBIT' as const, amount: 200 },
        { accountId: 'acc-2', entryType: 'CREDIT' as const, amount: 200 },
      ],
    };
    updateUseCaseMock.execute.mockResolvedValue({ id: 'tx-1', ...dto });

    const result = await controller.update(mockUser, 'tx-1', dto);

    expect(updateUseCaseMock.execute).toHaveBeenCalledWith('user-ledger-1', 'tx-1', dto);
    expect(result).toEqual({ id: 'tx-1', ...dto });
  });

  it('delete delegates id to DeleteTransactionUseCase', async () => {
    deleteUseCaseMock.execute.mockResolvedValue({ id: 'tx-1', success: true });

    const result = await controller.delete(mockUser, 'tx-1');

    expect(deleteUseCaseMock.execute).toHaveBeenCalledWith('user-ledger-1', 'tx-1');
    expect(result).toEqual({ id: 'tx-1', success: true });
  });
});
