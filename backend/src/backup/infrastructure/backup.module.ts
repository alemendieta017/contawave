import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { BackupService } from '../application/backup.service';
import { WorkspaceBackupPort } from '../application/ports/workspace-backup.port';
import { BackupController } from './http/backup.controller';
import { TypeOrmWorkspaceBackupAdapter } from './persistence/queries/typeorm-workspace-backup.adapter';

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
