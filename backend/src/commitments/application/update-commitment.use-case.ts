import { Injectable } from '@nestjs/common';
import {
  CommitmentDto,
  CommitmentFlowDirection,
  CommitmentOriginType,
  UpdateCommitmentRequest,
  UpdateCommitmentRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import {
  buildCommitmentTransactionDescription,
  calculateCommitmentDerived,
  calculateInstallmentDerived,
} from '../domain/commitment-calculator';
import { CommitmentRepository } from '../domain/repositories/commitment.repository';
import { ContactRepository } from '../domain/repositories/contact.repository';
import { GetCommitmentsUseCase } from './get-commitments.use-case';

@Injectable()
export class UpdateCommitmentUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly commitmentRepository: CommitmentRepository,
    private readonly contactRepository: ContactRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
  ) {}

  private async resolveOriginAccounts(
    userId: string,
    direction: CommitmentFlowDirection,
    originType: CommitmentOriginType,
    categoryAccountId?: string | null,
    cashAccountId?: string | null,
  ): Promise<{ counterpartId: string; categoryId: string | null; cashId: string | null }> {
    if (originType === 'CATEGORY') {
      if (!categoryAccountId) {
        throw new DomainValidationException(
          'Debe seleccionar una categoría para el origen CATEGORY',
        );
      }
      const cat = await this.accountRepository.findById(categoryAccountId, userId);
      if (!cat || !cat.id) {
        throw new EntityNotFoundException('Categoría no encontrada');
      }
      const expectedType = direction === 'INFLOW' ? 'INCOME' : 'EXPENSE';
      if (cat.type !== expectedType) {
        throw new DomainValidationException(
          `La cuenta ${cat.name} debe ser de tipo ${expectedType === 'INCOME' ? 'Ingreso' : 'Gasto'}`,
        );
      }
      return { counterpartId: cat.id, categoryId: cat.id, cashId: null };
    }

    if (originType === 'CASH_TRANSFER') {
      if (!cashAccountId) {
        throw new DomainValidationException('Debe seleccionar una cuenta de efectivo o banco');
      }
      const cashAcc = await this.accountRepository.findById(cashAccountId, userId);
      if (!cashAcc || !cashAcc.id || !cashAcc.isCashOrBank) {
        throw new DomainValidationException('La cuenta seleccionada debe ser de efectivo o banco');
      }
      return { counterpartId: cashAcc.id, categoryId: null, cashId: cashAcc.id };
    }

    const capitalAcc = await this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL');
    return { counterpartId: capitalAcc.id, categoryId: null, cashId: null };
  }

  async execute(
    userId: string,
    commitmentId: string,
    dto: UpdateCommitmentRequest,
  ): Promise<CommitmentDto> {
    const parsed = UpdateCommitmentRequestSchema.parse(dto);

    await this.txManager.runInTransaction(
      async () => {
        const commitment = await this.commitmentRepository.findByIdWithDetails(
          commitmentId,
          userId,
        );
        if (!commitment) {
          throw new EntityNotFoundException(`Compromiso con ID ${commitmentId} no encontrado`);
        }

        let contactName = commitment.contactName || 'Contacto';
        if (parsed.contactId && parsed.contactId !== commitment.contactId) {
          const nextContact = await this.contactRepository.findById(parsed.contactId, userId);
          if (!nextContact) {
            throw new EntityNotFoundException('Contacto seleccionado no encontrado');
          }
          commitment.contactId = nextContact.id;
          commitment.contactName = nextContact.name;
          contactName = nextContact.name;
        }

        if (parsed.description !== undefined) {
          commitment.description = parsed.description.trim();
        }
        if (parsed.notes !== undefined) {
          commitment.notes = parsed.notes ?? null;
        }

        const nextOriginType = parsed.originType ?? commitment.originType;
        const nextCategoryId =
          parsed.categoryAccountId !== undefined
            ? parsed.categoryAccountId
            : commitment.categoryAccountId;
        const nextCashId =
          parsed.cashAccountId !== undefined ? parsed.cashAccountId : commitment.cashAccountId;

        const originChanged =
          nextOriginType !== commitment.originType ||
          nextCategoryId !== commitment.categoryAccountId ||
          nextCashId !== commitment.cashAccountId;

        const txDesc = buildCommitmentTransactionDescription(
          commitment.direction,
          contactName,
          commitment.description,
        );

        if (originChanged) {
          const derivedInsts = (commitment.installments || []).map((inst) => ({
            dueDate: inst.dueDate ? String(inst.dueDate) : null,
            ...calculateInstallmentDerived(inst),
          }));
          const derived = calculateCommitmentDerived(commitment.totalAmount, derivedInsts);
          if (derived.settledAmount > 0.0001) {
            throw new DomainValidationException(
              'No se puede modificar el origen contable de un compromiso con cobros o pagos registrados',
            );
          }

          const resolved = await this.resolveOriginAccounts(
            userId,
            commitment.direction,
            nextOriginType,
            nextCategoryId,
            nextCashId,
          );
          commitment.originType = nextOriginType;
          commitment.categoryAccountId = resolved.categoryId;
          commitment.cashAccountId = resolved.cashId;

          if (commitment.initialTransaction) {
            const totalBase = Number(commitment.totalAmount);
            await this.systemAccountService.rebuildTransactionEntries(
              userId,
              commitment.initialTransactionId,
              [
                {
                  accountId:
                    commitment.direction === 'INFLOW'
                      ? commitment.controlAccountId
                      : resolved.counterpartId,
                  entryType: 'DEBIT',
                  amountBase: totalBase,
                },
                {
                  accountId:
                    commitment.direction === 'INFLOW'
                      ? resolved.counterpartId
                      : commitment.controlAccountId,
                  entryType: 'CREDIT',
                  amountBase: totalBase,
                },
              ],
              txDesc,
            );
          }
        } else if (
          commitment.initialTransaction &&
          (parsed.contactId || parsed.description !== undefined)
        ) {
          await this.commitmentRepository.updateInitialTransactionDescription(
            commitment.initialTransactionId,
            userId,
            txDesc,
          );
        }

        await this.commitmentRepository.saveCommitment(commitment);
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getCommitmentsUseCase.getById(userId, commitmentId);
  }
}
