import { Test, TestingModule } from '@nestjs/testing';
import { User } from '@/auth/domain/models/user.model';
import { BackupData, BackupService } from '@/backup/application/services/backup.service';
import { BackupController } from '@/backup/infrastructure/http/backup.controller';

describe('BackupController', () => {
  let controller: BackupController;
  let backupService: { exportBackup: jest.Mock; importBackup: jest.Mock };

  const user = { id: 'user-backup-1' } as User;

  beforeEach(async () => {
    backupService = {
      exportBackup: jest.fn(),
      importBackup: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [BackupController],
      providers: [
        {
          provide: BackupService,
          useValue: backupService,
        },
      ],
    }).compile();

    controller = module.get<BackupController>(BackupController);
  });

  it('delegates exportBackup to BackupService with current user id', async () => {
    const exported: BackupData = {
      accounts: [{ id: 'a-1' }],
      budgets: [],
      transactions: [],
      journalEntries: [],
    };
    backupService.exportBackup.mockResolvedValue(exported);

    const result = await controller.exportBackup(user);

    expect(backupService.exportBackup).toHaveBeenCalledWith('user-backup-1');
    expect(result).toEqual(exported);
  });

  it('delegates importBackup to BackupService with current user id and payload', async () => {
    const payload: BackupData = {
      accounts: [],
      budgets: [],
      transactions: [],
      journalEntries: [],
    };
    backupService.importBackup.mockResolvedValue({ success: true });

    const result = await controller.importBackup(user, payload);

    expect(backupService.importBackup).toHaveBeenCalledWith('user-backup-1', payload);
    expect(result).toEqual({ success: true });
  });
});
