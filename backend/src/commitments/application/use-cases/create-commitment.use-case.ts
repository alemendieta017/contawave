import { Injectable } from '@nestjs/common';
import {
  CommitmentDto,
  CommitmentFlowDirection,
  CommitmentOriginType,
  CreateCommitmentRequest,
  CreateCommitmentRequestSchema,
} from '@sistema-contable/shared';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import {
  buildCommitmentTransactionDescription,
  getTodayIsoDate,
  roundMoney,
} from '../../domain/calculators/commitment-calculator';
import { CommitmentRepository } from '../../domain/repositories/commitment.repository';
import { ContactRepository } from '../../domain/repositories/contact.repository';
import { GetCommitmentsUseCase } from './get-commitments.use-case';

@Injectable()
export class CreateCommitmentUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly contactRepository: ContactRepository,
    private readonly accountRepository: AccountRepository,
    private readonly commitmentRepository: CommitmentRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly getCommitmentsUseCase: GetCommitmentsUseCase,
  ) {}

  private async resolveCategoryCounterpart(
    userId: string,
    direction: CommitmentFlowDirection,
    categoryAccountId?: string | null,
  ): Promise<{ counterpartAccountId: string; categoryId: string; cashId: null }> {
    if (!categoryAccountId) {
      throw new DomainValidationException('Debe seleccionar una categoría contable');
    }
    const cat = await this.accountRepository.findById(categoryAccountId, userId);
    if (!cat || !cat.id) {
      throw new EntityNotFoundException('Categoría seleccionada no encontrada');
    }
    const expectedType = direction === 'INFLOW' ? 'INCOME' : 'EXPENSE';
    if (cat.type !== expectedType) {
      throw new DomainValidationException(
        `La cuenta ${cat.name} debe ser de tipo ${expectedType === 'INCOME' ? 'Ingreso' : 'Gasto'}`,
      );
    }
    return { counterpartAccountId: cat.id, categoryId: cat.id, cashId: null };
  }

  private async resolveCashTransferCounterpart(
    userId: string,
    cashAccountId?: string | null,
  ): Promise<{ counterpartAccountId: string; categoryId: null; cashId: string }> {
    if (!cashAccountId) {
      throw new DomainValidationException('Debe seleccionar una cuenta de efectivo o banco');
    }
    const cashAcc = await this.accountRepository.findById(cashAccountId, userId);
    if (!cashAcc || !cashAcc.id) {
      throw new EntityNotFoundException('Cuenta de efectivo/banco no encontrada');
    }
    if (!cashAcc.isCashOrBank) {
      throw new DomainValidationException(
        `La cuenta ${cashAcc.name} debe ser una cuenta líquida (efectivo o banco)`,
      );
    }
    return { counterpartAccountId: cashAcc.id, categoryId: null, cashId: cashAcc.id };
  }

  private async resolveCounterpartAccount(
    userId: string,
    direction: CommitmentFlowDirection,
    originType: CommitmentOriginType,
    categoryAccountId?: string | null,
    cashAccountId?: string | null,
  ): Promise<{
    counterpartAccountId: string;
    categoryId: string | null;
    cashId: string | null;
  }> {
    if (originType === 'CATEGORY') {
      return this.resolveCategoryCounterpart(userId, direction, categoryAccountId);
    }

    if (originType === 'CASH_TRANSFER') {
      return this.resolveCashTransferCounterpart(userId, cashAccountId);
    }

    const capitalAcc = await this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL');
    return { counterpartAccountId: capitalAcc.id, categoryId: null, cashId: null };
  }

  async execute(userId: string, dto: CreateCommitmentRequest): Promise<CommitmentDto> {
    const parsed = CreateCommitmentRequestSchema.parse(dto);
    const totalAmount = roundMoney(parsed.totalAmount);
    const accountingDate = parsed.accountingDate || getTodayIsoDate();

    const createdId = await this.txManager.runInTransaction(
      async () => {
        const contact = await this.contactRepository.findById(parsed.contactId, userId);
        if (!contact) {
          throw new EntityNotFoundException('Contacto no encontrado');
        }

        const controlRole =
          parsed.direction === 'INFLOW' ? 'ACCOUNTS_RECEIVABLE' : 'ACCOUNTS_PAYABLE';
        const controlAccount = await this.systemAccountService.getOrCreateSystemAccount(
          userId,
          controlRole,
        );

        const { counterpartAccountId, categoryId, cashId } = await this.resolveCounterpartAccount(
          userId,
          parsed.direction,
          parsed.originType,
          parsed.categoryAccountId,
          parsed.cashAccountId,
        );

        const debitAccountId =
          parsed.direction === 'INFLOW' ? controlAccount.id : counterpartAccountId;
        const creditAccountId =
          parsed.direction === 'INFLOW' ? counterpartAccountId : controlAccount.id;

        const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
          accountingDate,
          description: buildCommitmentTransactionDescription(
            parsed.direction,
            contact.name,
            parsed.description,
          ),
          debitAccountId,
          creditAccountId,
          amountBase: totalAmount,
          originModule: 'COMMITMENT',
        });

        const savedCommitment = await this.commitmentRepository.createCommitment({
          userId,
          contactId: contact.id,
          direction: parsed.direction,
          originType: parsed.originType,
          description: parsed.description.trim(),
          notes: parsed.notes ?? null,
          totalAmount,
          categoryAccountId: categoryId,
          cashAccountId: cashId,
          controlAccountId: controlAccount.id,
          initialTransactionId: transaction.id!,
          installments: parsed.installments.map((row, index) => ({
            installmentNumber: index + 1,
            dueDate: row.dueDate ?? null,
            amount: roundMoney(row.amount),
          })),
        });

        return savedCommitment.id;
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.getCommitmentsUseCase.getById(userId, createdId);
  }
}
