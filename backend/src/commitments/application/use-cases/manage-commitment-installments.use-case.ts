import { Injectable } from '@nestjs/common';
import {
  AddCommitmentInstallmentRequest,
  AddCommitmentInstallmentRequestSchema,
  CommitmentDto,
} from '@sistema-contable/shared';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  calculateInstallmentDerived,
  roundMoney,
} from '../../domain/calculators/commitment-calculator';
import { CommitmentRepository } from '../../domain/repositories/commitment.repository';
import { GetCommitmentsUseCase } from './get-commitments.use-case';

@Injectable()
export class ManageCommitmentInstallmentsUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly commitmentRepository: CommitmentRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
  ) {}

  async addInstallment(
    userId: string,
    commitmentId: string,
    dto: AddCommitmentInstallmentRequest,
  ): Promise<CommitmentDto> {
    const parsed = AddCommitmentInstallmentRequestSchema.parse(dto);
    const addAmount = roundMoney(parsed.amount);

    await this.txManager.runInTransaction(
      async () => {
        const commitment = await this.commitmentRepository.findByIdWithDetails(
          commitmentId,
          userId,
        );
        if (!commitment) {
          throw new EntityNotFoundException(`Compromiso con ID ${commitmentId} no encontrado`);
        }

        const maxNum = (commitment.installments || []).reduce(
          (max, inst) => Math.max(max, inst.installmentNumber),
          0,
        );

        await this.commitmentRepository.createInstallment({
          commitmentId,
          installmentNumber: maxNum + 1,
          dueDate: parsed.dueDate ?? null,
          amount: addAmount,
        });

        const newTotal = roundMoney(Number(commitment.totalAmount) + addAmount);
        commitment.totalAmount = newTotal;
        await this.commitmentRepository.saveCommitment(commitment);

        await this.systemAccountService.syncCommitmentInitialTransactionAmount(
          userId,
          commitment,
          newTotal,
        );
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getCommitmentsUseCase.getById(userId, commitmentId);
  }

  async deleteInstallment(
    userId: string,
    commitmentId: string,
    installmentId: string,
  ): Promise<CommitmentDto> {
    await this.txManager.runInTransaction(
      async () => {
        const commitment = await this.commitmentRepository.findByIdWithDetails(
          commitmentId,
          userId,
        );
        if (!commitment) {
          throw new EntityNotFoundException(`Compromiso con ID ${commitmentId} no encontrado`);
        }

        const installments = (commitment.installments || [])
          .slice()
          .sort((a, b) => a.installmentNumber - b.installmentNumber);

        if (installments.length <= 1) {
          throw new DomainValidationException('El compromiso debe conservar al menos 1 cuota');
        }

        const target = installments.find((i) => i.id === installmentId);
        if (!target) {
          throw new EntityNotFoundException(`Cuota con ID ${installmentId} no encontrada`);
        }

        const derived = calculateInstallmentDerived(target);
        if (derived.settledAmount > 0.0001) {
          throw new DomainValidationException(
            'No se puede quitar una cuota que ya tiene cobros o pagos asentados',
          );
        }

        await this.commitmentRepository.deleteInstallmentAndSettlements(
          installmentId,
          commitmentId,
        );

        const remaining = installments.filter((i) => i.id !== installmentId);
        for (let idx = 0; idx < remaining.length; idx++) {
          remaining[idx].installmentNumber = idx + 1;
        }
        await this.commitmentRepository.saveInstallments(remaining);

        const newTotal = roundMoney(remaining.reduce((sum, i) => sum + Number(i.amount), 0));
        commitment.totalAmount = newTotal;
        await this.commitmentRepository.saveCommitment(commitment);

        await this.systemAccountService.syncCommitmentInitialTransactionAmount(
          userId,
          commitment,
          newTotal,
        );
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getCommitmentsUseCase.getById(userId, commitmentId);
  }
}
