import { Injectable } from '@nestjs/common';
import {
  DangerZoneAction,
  DangerZoneResponse,
  FactoryResetRequest,
} from '@sistema-contable/shared';
import { GoogleTokenVerifierPort } from '../../../auth/application/ports/google-token-verifier.port';
import { UserRepository } from '../../../auth/domain/repositories/user.repository';
import { User } from '../../../auth/domain/models/user.model';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { seedYearPeriodsAndBudgets } from '../../../periods/application/helpers/period-seeding.helper';
import { PeriodBalanceQueryPort } from '../../../periods/application/ports/period-balance-query.port';
import { PeriodRepository } from '../../../periods/domain/repositories/period.repository';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { resolveAndVerifyDangerZoneUser } from '../helpers/danger-zone-reauth.helper';
import { WorkspacePurgePort } from '../ports/workspace-purge.port';

@Injectable()
export class FactoryResetUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly userRepository: UserRepository,
    private readonly workspacePurgePort: WorkspacePurgePort,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly periodRepository: PeriodRepository,
    private readonly periodBalanceQuery: PeriodBalanceQueryPort,
    private readonly googleTokenVerifier: GoogleTokenVerifierPort,
  ) {}

  async execute(userOrId: User | string, dto: FactoryResetRequest): Promise<DangerZoneResponse> {
    const { userId } = await resolveAndVerifyDangerZoneUser(
      userOrId,
      this.userRepository,
      dto,
      this.googleTokenVerifier,
    );

    await this.txManager.runInTransaction(
      async () => {
        await this.workspacePurgePort.purgeUserAccountingData(userId);

        const baseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
        await this.userRepository.provisionStarterAccounts(userId, baseCurrency.id);

        const currentYear = new Date().getFullYear();
        await seedYearPeriodsAndBudgets(
          this.periodRepository,
          this.periodBalanceQuery,
          userId,
          currentYear,
        );

        await this.workspacePurgePort.resetUserOnboarding(userId);
      },
      { isolation: 'SERIALIZABLE' },
    );

    return {
      success: true,
      message: 'Todos los datos contables han sido restablecidos de fábrica con éxito.',
      action: DangerZoneAction.FACTORY_RESET,
      timestamp: new Date().toISOString(),
    };
  }
}
