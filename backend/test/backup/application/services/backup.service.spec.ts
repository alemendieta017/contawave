import { BackupService } from '@/backup/application/services/backup.service';
import { BackupData, WorkspaceBackupPort } from '@/backup/application/ports/workspace-backup.port';
import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('BackupService', () => {
  let service: BackupService;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let workspaceBackupMock: jest.Mocked<WorkspaceBackupPort>;
  let userCurrencyServiceMock: { getUserBaseCurrency: jest.Mock };

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    workspaceBackupMock = {
      exportUserData: jest.fn(),
      replaceUserData: jest.fn(),
    };

    userCurrencyServiceMock = {
      getUserBaseCurrency: jest.fn(),
    };

    service = new BackupService(
      txManagerMock,
      workspaceBackupMock,
      userCurrencyServiceMock as unknown as UserCurrencyService,
    );
  });

  describe('exportBackup', () => {
    it('delegates to WorkspaceBackupPort.exportUserData', async () => {
      const payload: BackupData = {
        accounts: [{ id: 'acc-1' }],
        budgets: [],
        transactions: [{ id: 'tx-1' }],
        journalEntries: [],
      };
      workspaceBackupMock.exportUserData.mockResolvedValue(payload);

      const result = await service.exportBackup('user-1');

      expect(workspaceBackupMock.exportUserData).toHaveBeenCalledWith('user-1');
      expect(result).toEqual(payload);
    });
  });

  describe('importBackup', () => {
    it('throws DomainValidationException when accounts or transactions are missing', async () => {
      await expect(
        service.importBackup('user-1', { transactions: [] } as unknown as BackupData),
      ).rejects.toThrow(DomainValidationException);

      await expect(
        service.importBackup('user-1', { accounts: [] } as unknown as BackupData),
      ).rejects.toThrow(DomainValidationException);

      expect(txManagerMock.runInTransaction).not.toHaveBeenCalled();
    });

    it('runs replaceUserData inside a SERIALIZABLE transaction and resolves fallback base currency', async () => {
      const payload: BackupData = {
        accounts: [{ id: 'acc-1', name: 'Caja' }],
        budgets: [{ id: 'b-1' }],
        transactions: [{ id: 'tx-1' }],
        journalEntries: [{ id: 'je-1' }],
      };
      userCurrencyServiceMock.getUserBaseCurrency.mockResolvedValue({
        id: 'curr-pyg',
        code: 'PYG',
      });
      workspaceBackupMock.replaceUserData.mockImplementation(
        async (_userId, _data, resolveFallbackCurrencyId) => {
          const fallbackId = await resolveFallbackCurrencyId();
          expect(fallbackId).toBe('curr-pyg');
        },
      );

      const result = await service.importBackup('user-1', payload);

      expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
        isolation: 'SERIALIZABLE',
      });
      expect(workspaceBackupMock.replaceUserData).toHaveBeenCalledWith(
        'user-1',
        payload,
        expect.any(Function),
      );
      expect(userCurrencyServiceMock.getUserBaseCurrency).toHaveBeenCalledWith('user-1');
      expect(result).toEqual({ success: true });
    });
  });
});
