import { Injectable } from '@nestjs/common';
import {
  CommitmentDto,
  RescheduleCommitmentInstallmentRequest,
  RescheduleCommitmentInstallmentRequestSchema,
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
export class RescheduleCommitmentInstallmentUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly commitmentRepository: CommitmentRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
  ) {}

  async execute(
    userId: string,
    installmentId: string,
    dto: RescheduleCommitmentInstallmentRequest,
  ): Promise<CommitmentDto> {
    const parsed = RescheduleCommitmentInstallmentRequestSchema.parse(dto);

    const commitmentId = await this.txManager.runInTransaction(
      async () => {
        const found = await this.commitmentRepository.findInstallmentByIdWithDetails(installmentId);

        if (!found || found.commitment.userId !== userId) {
          throw new EntityNotFoundException(`Cuota con ID ${installmentId} no encontrada`);
        }

        const { installment, commitment } = found;
        installment.dueDate = parsed.dueDate ?? null;

        let amountChanged = false;
        if (parsed.amount !== undefined) {
          const nextAmount = roundMoney(parsed.amount);
          if (Math.abs(nextAmount - Number(installment.amount)) > 0.0001) {
            const derived = calculateInstallmentDerived(installment);
            if (derived.settledAmount > 0.0001) {
              throw new DomainValidationException(
                'No se puede cambiar el monto de una cuota que ya tiene cobros o pagos asentados',
              );
            }
            installment.amount = nextAmount;
            amountChanged = true;
          }
        }

        await this.commitmentRepository.saveInstallment(installment);

        if (amountChanged) {
          const allInstallments = await this.commitmentRepository.findInstallmentsByCommitment(
            commitment.id,
          );
          const newTotal = roundMoney(
            allInstallments.reduce((sum, item) => sum + Number(item.amount), 0),
          );
          commitment.totalAmount = newTotal;
          await this.commitmentRepository.saveCommitment(commitment);

          await this.systemAccountService.syncCommitmentInitialTransactionAmount(
            userId,
            commitment,
            newTotal,
          );
        }

        return commitment.id;
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getCommitmentsUseCase.getById(userId, commitmentId);
  }
}
