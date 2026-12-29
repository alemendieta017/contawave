import { Injectable } from '@nestjs/common';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '../../../shared/domain/exceptions/domain.exception';
import { BackupData, WorkspaceBackupPort } from '../ports/workspace-backup.port';

export type { BackupData };

@Injectable()
export class BackupService {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly workspaceBackupPort: WorkspaceBackupPort,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async exportBackup(userId: string): Promise<BackupData> {
    return this.workspaceBackupPort.exportUserData(userId);
  }

  async importBackup(userId: string, data: BackupData): Promise<{ success: boolean }> {
    if (!data.accounts || !data.transactions) {
      throw new DomainValidationException('Invalid backup payload');
    }

    return this.txManager.runInTransaction(
      async () => {
        await this.workspaceBackupPort.replaceUserData(userId, data, async () => {
          const baseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
          return baseCurrency.id;
        });

        return { success: true };
      },
      { isolation: 'SERIALIZABLE' },
    );
  }
}
