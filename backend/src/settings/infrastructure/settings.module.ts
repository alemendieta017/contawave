import { Module } from '@nestjs/common';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { PeriodsModule } from '../../periods/infrastructure/periods.module';
import { DeleteUserAccountUseCase } from '../application/delete-account.use-case';
import { FactoryResetUseCase } from '../application/factory-reset.use-case';
import { WorkspacePurgePort } from '../application/ports/workspace-purge.port';
import { DangerZoneController } from './http/danger-zone.controller';
import { TypeOrmWorkspacePurgeAdapter } from './persistence/queries/typeorm-workspace-purge.adapter';

@Module({
  imports: [AuthModule, CurrenciesModule, PeriodsModule],
  controllers: [DangerZoneController],
  providers: [
    FactoryResetUseCase,
    DeleteUserAccountUseCase,
    TypeOrmWorkspacePurgeAdapter,
    {
      provide: WorkspacePurgePort,
      useExisting: TypeOrmWorkspacePurgeAdapter,
    },
  ],
  exports: [FactoryResetUseCase, DeleteUserAccountUseCase],
})
export class SettingsModule {}
