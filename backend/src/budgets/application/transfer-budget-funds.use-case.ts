import { Injectable } from '@nestjs/common';
import {
  CashFlowDirection,
  TransferBudgetFundsRequest,
  TransferBudgetFundsResponse,
} from '@sistema-contable/shared';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { BudgetEnvelope, BudgetItem, BudgetReassignment } from '../domain/budget.model';
import { BudgetRepository } from '../domain/repositories/budget.repository';
import {
  BudgetAccountSummary,
  BudgetAnalyticsQueryPort,
} from './ports/budget-analytics-query.port';

@Injectable()
export class TransferBudgetFundsUseCase {
  constructor(
    private readonly transactionManager: TransactionManager,
    private readonly budgetRepository: BudgetRepository,
    private readonly analyticsQuery: BudgetAnalyticsQueryPort,
  ) {}

  async execute(
    userId: string,
    dto: TransferBudgetFundsRequest,
  ): Promise<TransferBudgetFundsResponse> {
    const { periodId, sourceAccountId, targetAccountId, amount, reason } = dto;

    if (sourceAccountId === targetAccountId) {
      throw new DomainValidationException(
        'La cuenta origen y la cuenta destino no pueden ser la misma.',
      );
    }

    if (amount <= 0) {
      throw new DomainValidationException('El monto a transferir debe ser mayor a cero.');
    }

    return this.transactionManager.runInTransaction(async () => {
      const period = await this.analyticsQuery.findPeriodByIdAndUser(periodId, userId);

      if (!period) {
        throw new EntityNotFoundException(`Period with ID '${periodId}' not found.`);
      }

      // Fetch source and target account entities
      const sourceAccount = await this.analyticsQuery.findUserAccountById(userId, sourceAccountId);
      if (!sourceAccount) {
        throw new EntityNotFoundException(
          `Source account with ID '${sourceAccountId}' not found or not owned by user.`,
        );
      }

      const targetAccount = await this.analyticsQuery.findUserAccountById(userId, targetAccountId);
      if (!targetAccount) {
        throw new EntityNotFoundException(
          `Target account with ID '${targetAccountId}' not found or not owned by user.`,
        );
      }

      // Fetch or create budget header
      let budget = await this.budgetRepository.findByUserAndPeriodId(userId, periodId, {
        includeItems: true,
      });

      if (!budget) {
        budget = await this.budgetRepository.saveEnvelope(
          new BudgetEnvelope(undefined, userId, periodId, period.name, []),
        );
      }

      const items = budget.items || [];
      let sourceItem = items.find((i) => i.accountId === sourceAccountId);
      let targetItem = items.find((i) => i.accountId === targetAccountId);

      // Determine flow directions for source and target
      const getAccountDirection = (
        acc: BudgetAccountSummary,
        item?: BudgetItem,
      ): CashFlowDirection => {
        if (item?.cashFlowDirection) {
          return item.cashFlowDirection;
        }
        if (acc.type === 'INCOME') {
          return CashFlowDirection.INGRESO_EFECTIVO;
        }
        if (acc.type === 'EXPENSE') {
          return CashFlowDirection.EGRESO_EFECTIVO;
        }
        // Assets / Liabilities default to EGRESO_EFECTIVO (Salida: Aportes / Pagos)
        return CashFlowDirection.EGRESO_EFECTIVO;
      };

      const sourceDirection = getAccountDirection(sourceAccount, sourceItem);
      const targetDirection = getAccountDirection(targetAccount, targetItem);

      if (sourceDirection !== targetDirection) {
        throw new DomainValidationException(
          'No se pueden transferir fondos entre cuentas con diferente dirección de flujo de caja (Salida vs Entrada)',
        );
      }

      const sourceBudgeted = sourceItem ? Number(sourceItem.amount) : 0;

      // Query executed amount for source account in this period
      const sourceEntries = await this.analyticsQuery.getAccountJournalEntriesInDateRange(
        userId,
        sourceAccountId,
        period.startDate,
        period.endDate,
      );

      let sourceDebits = 0;
      let sourceCredits = 0;
      for (const entry of sourceEntries) {
        if (entry.entryType === 'DEBIT') {
          sourceDebits += Number(entry.amount);
        } else {
          sourceCredits += Number(entry.amount);
        }
      }

      let sourceExecuted = 0;
      if (sourceDirection === CashFlowDirection.EGRESO_EFECTIVO) {
        if (sourceAccount.type === 'EXPENSE') {
          sourceExecuted = Math.max(0, sourceDebits - sourceCredits);
        } else {
          sourceExecuted = Math.max(0, sourceDebits);
        }
      } else {
        if (sourceAccount.type === 'INCOME') {
          sourceExecuted = Math.max(0, sourceCredits - sourceDebits);
        } else {
          sourceExecuted = Math.max(0, sourceCredits);
        }
      }

      const sourceAvailable = sourceBudgeted - sourceExecuted;

      if (sourceAvailable < amount) {
        throw new DomainValidationException(
          `Insufficient available residual budget in source account. Available: ${sourceAvailable}, Requested: ${amount}.`,
        );
      }

      // Perform transfer
      if (sourceItem) {
        sourceItem.amount = sourceBudgeted - amount;
      } else {
        sourceItem = new BudgetItem(
          undefined,
          budget.id!,
          sourceAccountId,
          Math.max(0, sourceBudgeted - amount),
          null,
          null,
          sourceDirection,
        );
      }
      await this.budgetRepository.saveItem(sourceItem);

      const targetBudgeted = targetItem ? Number(targetItem.amount) : 0;
      if (targetItem) {
        targetItem.amount = targetBudgeted + amount;
      } else {
        targetItem = new BudgetItem(
          undefined,
          budget.id!,
          targetAccountId,
          targetBudgeted + amount,
          null,
          null,
          targetDirection,
        );
      }
      const savedTargetItem = await this.budgetRepository.saveItem(targetItem);

      // Create audit log
      const savedReassignment = await this.budgetRepository.saveReassignment(
        new BudgetReassignment(
          undefined,
          userId,
          periodId,
          sourceAccountId,
          targetAccountId,
          amount,
          reason || null,
        ),
      );

      return {
        success: true,
        reassignmentId: savedReassignment.id!,
        updatedSourceAvailable: sourceAvailable - amount,
        updatedTargetAvailable: savedTargetItem.amount || 0,
      };
    });
  }
}
