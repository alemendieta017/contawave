import { Injectable } from '@nestjs/common';
import { getLatestDeletableLoanAllocation, LoanDto } from '@sistema-contable/shared';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  calculateLoanInstallmentDerived,
  roundMoney,
} from '../../domain/calculators/loan-calculator';
import { LoanRepository } from '../../domain/repositories/loan.repository';
import { GetLoansUseCase } from './get-loans.use-case';

@Injectable()
export class DeleteLoanPaymentUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly loanRepository: LoanRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getLoansUseCase: GetLoansUseCase,
  ) {}

  async execute(userId: string, allocationId: string): Promise<LoanDto> {
    const loanId = await this.txManager.runInTransaction(
      async () => {
        const allocation = await this.loanRepository.findAllocationWithLoan(allocationId);

        if (!allocation || allocation.installment?.loan?.userId !== userId) {
          throw new EntityNotFoundException(`Pago con ID ${allocationId} no encontrado`);
        }

        const loan = allocation.installment.loan;
        const chargeColumns = loan.chargeColumns || [];
        const decimals = Math.max(0, Math.min(4, loan.currency?.decimalPlaces ?? 0));
        const minUnit = 1 / Math.pow(10, decimals);

        const allInstallments = await this.loanRepository.findInstallmentsByLoanId(loan.id);

        const latestDeletable = getLatestDeletableLoanAllocation(allInstallments);
        if (!latestDeletable || latestDeletable.allocationId !== allocation.id) {
          const latestRefLabel = latestDeletable
            ? ` (cuota #${latestDeletable.installmentNumber})`
            : '';
          throw new DomainValidationException(
            `Solo podés eliminar el pago más reciente del préstamo${latestRefLabel}. Eliminá primero los pagos posteriores para mantener el orden del plan.`,
          );
        }

        // Restaurar ajustes puntuales de capital si una imputación histórica había marcado la cuota como saldada
        const adjustments = Array.isArray(allocation.principalAdjustmentsJson)
          ? allocation.principalAdjustmentsJson
          : [];
        if (adjustments.length > 0) {
          const instById = new Map(allInstallments.map((inst) => [inst.id, inst]));
          const allExist = adjustments.every((adj) => instById.has(adj.installmentId));
          const canRestoreAll =
            allExist &&
            adjustments.every((adj) => {
              const inst = instById.get(adj.installmentId)!;
              const remainingAllocs = (inst.allocations || []).filter(
                (a) => a.id !== allocation.id,
              );
              const derivedAfterDelete = calculateLoanInstallmentDerived(
                { ...inst, allocations: remainingAllocs },
                chargeColumns,
              );
              const restoredPrincipal = roundMoney(
                Number(inst.principalAmount) - Number(adj.deltaPrincipal || 0),
              );
              const minRequired = Math.max(minUnit, derivedAfterDelete.paidPrincipal);
              return restoredPrincipal + 0.0001 >= minRequired;
            });

          if (!canRestoreAll) {
            throw new DomainValidationException(
              'No se puede eliminar este pago histórico automáticamente porque las cuotas afectadas por su ajuste de capital fueron modificadas posteriormente. Conciliá el plan desde «Editar préstamo».',
            );
          }

          const restoredInstallments = adjustments.map((adj) => {
            const inst = instById.get(adj.installmentId)!;
            const nextPrincipal = roundMoney(
              Number(inst.principalAmount) - Number(adj.deltaPrincipal || 0),
            );
            inst.principalAmount = nextPrincipal;
            return {
              id: inst.id,
              loanId: inst.loanId,
              installmentNumber: inst.installmentNumber,
              dueDate: String(inst.dueDate),
              principalAmount: nextPrincipal,
              chargesJson: inst.chargesJson || {},
            };
          });
          await this.loanRepository.saveInstallments(restoredInstallments);
        }

        // 1. Eliminar físicamente la imputación (libera FKs ON DELETE RESTRICT hacia transactions/journal_entries)
        await this.loanRepository.deletePaymentAllocation(allocation.id);

        // 2. Eliminar físicamente el asiento del Libro Diario y revertir los saldos de las cuentas afectadas
        await this.systemAccountService.deleteTransactionWithBalances(
          userId,
          allocation.transactionId,
        );

        // 3. Re-evaluar si el préstamo debe volver de SETTLED a ACTIVE
        let totalPendingPrincipal = 0;
        for (const inst of allInstallments) {
          const remainingAllocs = (inst.allocations || []).filter((a) => a.id !== allocation.id);
          const derived = calculateLoanInstallmentDerived(
            { ...inst, allocations: remainingAllocs },
            chargeColumns,
          );
          totalPendingPrincipal += derived.pendingPrincipal;
        }

        if (loan.status === 'SETTLED' && roundMoney(totalPendingPrincipal) > 0.0001) {
          await this.loanRepository.updateLoan(loan.id, userId, { status: 'ACTIVE' });
        }

        return loan.id;
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getLoansUseCase.getById(userId, loanId);
  }
}
