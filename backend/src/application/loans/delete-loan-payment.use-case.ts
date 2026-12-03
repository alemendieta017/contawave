import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { getLatestDeletableLoanAllocation, LoanDto } from '@sistema-contable/shared';
import { LoanEntity } from '../../infrastructure/database/entities/loan.entity';
import { LoanInstallmentEntity } from '../../infrastructure/database/entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from '../../infrastructure/database/entities/loan-payment-allocation.entity';
import { calculateLoanInstallmentDerived, roundMoney } from '../../domain/loans/loan-calculator';
import { SystemAccountService } from '../commitments/system-account.service';
import { GetLoansUseCase } from './get-loans.use-case';

@Injectable()
export class DeleteLoanPaymentUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly getLoansUseCase: GetLoansUseCase,
  ) {}

  async execute(userId: string, allocationId: string): Promise<LoanDto> {
    const loanId = await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const allocation = await em.findOne(LoanPaymentAllocationEntity, {
        where: { id: allocationId },
        relations: [
          'installment',
          'installment.loan',
          'installment.loan.currency',
          'installment.loan.chargeColumns',
        ],
      });

      if (!allocation || allocation.installment?.loan?.userId !== userId) {
        throw new NotFoundException(`Pago con ID ${allocationId} no encontrado`);
      }

      const loan = allocation.installment.loan;
      const chargeColumns = loan.chargeColumns || [];
      const decimals = Math.max(0, Math.min(4, loan.currency?.decimalPlaces ?? 0));
      const minUnit = 1 / Math.pow(10, decimals);

      const allInstallments =
        (await em.find(LoanInstallmentEntity, {
          where: { loanId: loan.id },
          relations: ['allocations'],
        })) || [];

      const latestDeletable = getLatestDeletableLoanAllocation(allInstallments);
      if (!latestDeletable || latestDeletable.allocationId !== allocation.id) {
        const latestRefLabel = latestDeletable
          ? ` (cuota #${latestDeletable.installmentNumber})`
          : '';
        throw new BadRequestException(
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
            const remainingAllocs = (inst.allocations || []).filter((a) => a.id !== allocation.id);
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
          throw new BadRequestException(
            'No se puede eliminar este pago histórico automáticamente porque las cuotas afectadas por su ajuste de capital fueron modificadas posteriormente. Conciliá el plan desde «Editar préstamo».',
          );
        }

        for (const adj of adjustments) {
          const inst = instById.get(adj.installmentId)!;
          inst.principalAmount = roundMoney(
            Number(inst.principalAmount) - Number(adj.deltaPrincipal || 0),
          );
          await em.save(LoanInstallmentEntity, inst);
        }
      }

      // 1. Eliminar físicamente la imputación (libera FKs ON DELETE RESTRICT hacia transactions/journal_entries)
      await em.delete(LoanPaymentAllocationEntity, { id: allocation.id });

      // 2. Eliminar físicamente el asiento del Libro Diario y revertir los saldos de las cuentas afectadas
      await this.systemAccountService.deleteTransactionWithBalances(
        em,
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
        loan.status = 'ACTIVE';
        await em.save(LoanEntity, loan);
      }

      return loan.id;
    });

    return this.getLoansUseCase.getById(userId, loanId);
  }
}
