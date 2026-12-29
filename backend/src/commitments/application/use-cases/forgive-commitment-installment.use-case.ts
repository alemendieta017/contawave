import { Injectable } from '@nestjs/common';
import {
  CommitmentDto,
  ForgiveCommitmentInstallmentRequest,
  ForgiveCommitmentInstallmentRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { isControlAccount } from '../../../ledger/application/helpers/transaction-guards.helper';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  calculateInstallmentDerived,
  getTodayIsoDate,
} from '../../domain/calculators/commitment-calculator';
import { CommitmentRepository } from '../../domain/repositories/commitment.repository';
import { GetCommitmentsUseCase } from './get-commitments.use-case';

@Injectable()
export class ForgiveCommitmentInstallmentUseCase {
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
    dto: ForgiveCommitmentInstallmentRequest = {},
  ): Promise<CommitmentDto> {
    const parsed = ForgiveCommitmentInstallmentRequestSchema.parse(dto || {});
    const settledAt = parsed.settledAt || getTodayIsoDate();

    const commitmentId = await this.txManager.runInTransaction(
      async () => {
        const found = await this.commitmentRepository.findInstallmentByIdWithDetails(installmentId);

        if (!found || found.commitment.userId !== userId) {
          throw new EntityNotFoundException(`Cuota con ID ${installmentId} no encontrada`);
        }

        const { installment, commitment } = found;
        const derived = calculateInstallmentDerived(installment);

        if (derived.pendingAmount <= 0) {
          throw new DomainValidationException('Esta cuota no tiene saldo pendiente por condonar');
        }

        let adjustmentAccountId: string;
        if (parsed.expenseAccountId) {
          const expAcc = await this.accountRepository.findById(parsed.expenseAccountId, userId);
          if (!expAcc || !expAcc.id) {
            throw new EntityNotFoundException('Cuenta de ajuste o pérdida no encontrada');
          }
          if (expAcc.isCashOrBank) {
            throw new DomainValidationException(
              'La condonación no puede imputarse contra una cuenta de efectivo o banco',
            );
          }
          if (isControlAccount(expAcc)) {
            throw new DomainValidationException(
              'La condonación no puede imputarse contra una cuenta de control',
            );
          }
          adjustmentAccountId = expAcc.id;
        } else if (commitment.categoryAccountId) {
          adjustmentAccountId = commitment.categoryAccountId;
        } else {
          const capitalAcc = await this.systemAccountService.getOrCreateSystemAccount(
            userId,
            'CAPITAL',
          );
          adjustmentAccountId = capitalAcc.id;
        }

        const isInflow = commitment.direction === 'INFLOW';
        const debitAccountId = isInflow ? adjustmentAccountId : commitment.controlAccountId;
        const creditAccountId = isInflow ? commitment.controlAccountId : adjustmentAccountId;

        const contactName = commitment.contactName || 'Contacto';
        const reasonSuffix = parsed.reason ? ` (${parsed.reason})` : '';
        const txDesc = `Condonación cuota #${installment.installmentNumber} · ${contactName} — ${commitment.description}${reasonSuffix}`;

        const { transaction, debitEntry, creditEntry } =
          await this.systemAccountService.postDoubleEntry(userId, {
            accountingDate: settledAt,
            description: txDesc,
            debitAccountId,
            creditAccountId,
            amountBase: derived.pendingAmount,
            originModule: 'COMMITMENT',
            originEntityId: commitment.id,
          });

        const adjustmentEntry = isInflow ? debitEntry : creditEntry;

        await this.commitmentRepository.createSettlement({
          installmentId: installment.id,
          transactionId: transaction.id!,
          journalEntryId: adjustmentEntry.id!,
          settlementType: 'FORGIVEN',
          amount: derived.pendingAmount,
          settledAt,
        });

        return commitment.id;
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getCommitmentsUseCase.getById(userId, commitmentId);
  }
}
