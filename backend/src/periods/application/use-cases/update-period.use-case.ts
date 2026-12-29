import { Injectable } from '@nestjs/common';
import { PeriodResponse, UpdatePeriodRequest } from '@sistema-contable/shared';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import { EntityNotFoundException } from '../../../shared/domain/exceptions/domain.exception';
import { PeriodRepository } from '../../domain/repositories/period.repository';
import { BalanceUpdateService } from '../services/balance-update.service';

@Injectable()
export class UpdatePeriodUseCase {
  constructor(
    private readonly periodRepository: PeriodRepository,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly transactionManager: TransactionManager,
  ) {}

  async execute(
    userId: string,
    periodId: string,
    dto: UpdatePeriodRequest,
  ): Promise<PeriodResponse> {
    const status = dto.status;

    return this.transactionManager.runInTransaction(async () => {
      // 1. Fetch period to verify ownership
      const period = await this.periodRepository.findByIdAndUser(periodId, userId);

      if (!period) {
        throw new EntityNotFoundException(`Period with ID ${periodId} not found`);
      }

      const oldStatus = period.status;

      if (oldStatus === status) {
        return {
          id: period.id!,
          userId: period.userId,
          name: period.name,
          startDate: period.startDate,
          endDate: period.endDate,
          status: period.status,
        };
      }

      period.status = status;
      const updatedPeriod = await this.periodRepository.save(period);

      // If status changes from CLOSED to OPEN, call propagateBalancesFromPeriod
      if (oldStatus === 'CLOSED' && status === 'OPEN') {
        await this.balanceUpdateService.propagateBalancesFromPeriod(userId, periodId);
      }

      return {
        id: updatedPeriod.id!,
        userId: updatedPeriod.userId,
        name: updatedPeriod.name,
        startDate: updatedPeriod.startDate,
        endDate: updatedPeriod.endDate,
        status: updatedPeriod.status,
      };
    });
  }
}
