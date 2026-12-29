import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { BackupService } from '../application/services/backup.service';
import { WorkspaceBackupPort } from '../application/ports/workspace-backup.port';
import { BackupController } from './http/backup.controller';
import { TypeOrmWorkspaceBackupAdapter } from './persistence/adapters/typeorm-workspace-backup.adapter';

@Module({
  imports: [AuthModule, CurrenciesModule],
  providers: [
    BackupService,
    TypeOrmWorkspaceBackupAdapter,
    {
      provide: WorkspaceBackupPort,
      useExisting: TypeOrmWorkspaceBackupAdapter,
    },
  ],
  controllers: [BackupController],
  exports: [BackupService],
})
export class BackupModule {}
