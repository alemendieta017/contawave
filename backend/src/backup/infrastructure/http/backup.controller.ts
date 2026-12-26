import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { User } from '../../../auth/domain/user.model';
import { CurrentUser } from '../../../auth/infrastructure/http/current-user.decorator';
import { JwtAuthGuard } from '../../../auth/infrastructure/http/jwt-auth.guard';
import { BackupData, BackupService } from '../../application/backup.service';

@Controller('api/backup')
@UseGuards(JwtAuthGuard)
export class BackupController {
  constructor(private readonly backupService: BackupService) {}

  @Get('export')
  async exportBackup(@CurrentUser() user: User) {
    return this.backupService.exportBackup(user.id);
  }

  @Post('import')
  async importBackup(@CurrentUser() user: User, @Body() data: BackupData) {
    return this.backupService.importBackup(user.id, data);
  }
}
