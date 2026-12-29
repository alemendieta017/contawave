import { Injectable } from '@nestjs/common';
import {
  DangerZoneAction,
  DangerZoneResponse,
  DeleteAccountRequest,
} from '@sistema-contable/shared';
import { GoogleTokenVerifierPort } from '../../../auth/application/ports/google-token-verifier.port';
import { UserRepository } from '../../../auth/domain/repositories/user.repository';
import { User } from '../../../auth/domain/models/user.model';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { resolveAndVerifyDangerZoneUser } from '../helpers/danger-zone-reauth.helper';
import { WorkspacePurgePort } from '../ports/workspace-purge.port';

@Injectable()
export class DeleteUserAccountUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly userRepository: UserRepository,
    private readonly workspacePurgePort: WorkspacePurgePort,
    private readonly googleTokenVerifier: GoogleTokenVerifierPort,
  ) {}

  async execute(userOrId: User | string, dto: DeleteAccountRequest): Promise<DangerZoneResponse> {
    const { userId } = await resolveAndVerifyDangerZoneUser(
      userOrId,
      this.userRepository,
      dto,
      this.googleTokenVerifier,
    );

    await this.txManager.runInTransaction(
      async () => {
        await this.workspacePurgePort.purgeUserAccountingData(userId);
        await this.workspacePurgePort.purgeUserAndTokens(userId);
      },
      { isolation: 'SERIALIZABLE' },
    );

    return {
      success: true,
      message: 'La cuenta y todos los datos asociados han sido eliminados permanentemente.',
      action: DangerZoneAction.DELETE_ACCOUNT,
      timestamp: new Date().toISOString(),
    };
  }
}
