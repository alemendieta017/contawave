import { Injectable } from '@nestjs/common';
import {
  CommitmentDto,
  SettleCommitmentInstallmentRequest,
  SettleCommitmentInstallmentRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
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
export class SettleCommitmentInstallmentUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly commitmentRepository: CommitmentRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
  ) {}

  async execute(
    userId: string,
    installmentId: string,
    dto: SettleCommitmentInstallmentRequest,
  ): Promise<CommitmentDto> {
    const parsed = SettleCommitmentInstallmentRequestSchema.parse(dto);

    const commitmentId = await this.txManager.runInTransaction(
      async () => {
        const found = await this.commitmentRepository.findInstallmentByIdWithDetails(installmentId);

        if (!found || found.commitment.userId !== userId) {
          throw new EntityNotFoundException(`Cuota con ID ${installmentId} no encontrada`);
        }

        const { installment, commitment } = found;
        const derived = calculateInstallmentDerived(installment);

        if (derived.pendingAmount <= 0) {
          throw new DomainValidationException('Esta cuota ya se encuentra completamente saldada');
        }

        const requestedAmount = roundMoney(parsed.amount);
        if (requestedAmount > derived.pendingAmount + 0.01) {
          throw new DomainValidationException(
            `El monto a liquidar (${requestedAmount}) supera el saldo pendiente (${derived.pendingAmount})`,
          );
        }
        const settleAmount = Math.min(requestedAmount, derived.pendingAmount);

        const cashAccount = await this.accountRepository.findById(parsed.cashAccountId, userId);
        if (!cashAccount || !cashAccount.id) {
          throw new EntityNotFoundException('Cuenta de efectivo o banco no encontrada');
        }
        if (!cashAccount.isCashOrBank) {
          throw new DomainValidationException(
            `La cuenta ${cashAccount.name} debe ser una cuenta de efectivo o banco`,
          );
        }

        const isInflow = commitment.direction === 'INFLOW';
        const debitAccountId = isInflow ? cashAccount.id : commitment.controlAccountId;
        const creditAccountId = isInflow ? commitment.controlAccountId : cashAccount.id;

        const actionLabel = isInflow ? 'Cobro' : 'Pago';
        const contactName = commitment.contactName || 'Contacto';
        const txDesc = `${actionLabel} cuota #${installment.installmentNumber} · ${contactName} — ${commitment.description}`;

        const { transaction, debitEntry, creditEntry } =
          await this.systemAccountService.postDoubleEntry(userId, {
            accountingDate: parsed.settledAt,
            description: txDesc,
            debitAccountId,
            creditAccountId,
            amountBase: settleAmount,
            originModule: 'COMMITMENT',
            originEntityId: commitment.id,
          });

        const cashEntry = isInflow ? debitEntry : creditEntry;

        await this.commitmentRepository.createSettlement({
          installmentId: installment.id,
          transactionId: transaction.id!,
          journalEntryId: cashEntry.id!,
          settlementType: 'CASH',
          amount: settleAmount,
          settledAt: parsed.settledAt,
        });

        const remainder = roundMoney(derived.pendingAmount - settleAmount);
        if (remainder > 0.0001 && parsed.newDueDateForRemainder !== undefined) {
          await this.commitmentRepository.updateInstallmentDueDate(
            installment.id,
            parsed.newDueDateForRemainder ?? null,
          );
        }

        return commitment.id;
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getCommitmentsUseCase.getById(userId, commitmentId);
  }
}
