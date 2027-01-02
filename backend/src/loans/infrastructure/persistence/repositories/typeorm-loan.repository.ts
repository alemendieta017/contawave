import { Injectable } from '@nestjs/common';
import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { AccountPeriodBalanceEntity } from '../../../../periods/infrastructure/persistence/entities/account-period-balance.entity';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  Loan,
  LoanAllocationWithParent,
  LoanChargeColumn,
  LoanInstallment,
  LoanInstallmentWithParent,
  LoanPaymentAllocation,
  LoanTransactionRef,
} from '../../../domain/models/loan.model';
import {
  CreateLoanPaymentAllocationInput,
  CreateLoanRecordInput,
  LoanRepository,
  SaveLoanChargeColumnInput,
  SaveLoanInstallmentInput,
  UpdateLoanRecordInput,
} from '../../../domain/repositories/loan.repository';
import { LoanChargeColumnEntity } from '../entities/loan-charge-column.entity';
import { LoanInstallmentEntity } from '../entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from '../entities/loan-payment-allocation.entity';
import { LoanEntity } from '../entities/loan.entity';
import { LoanMapper } from '../mappers/loan.mapper';

const LOAN_RELATIONS = [
  'currency',
  'liabilityAccount',
  'defaultPaymentAccount',
  'initialTransaction',
  'initialTransaction.entries',
  'initialTransaction.entries.account',
  'chargeColumns',
  'chargeColumns.expenseAccount',
  'installments',
  'installments.allocations',
  'installments.allocations.transaction',
  'installments.allocations.transaction.entries',
  'installments.allocations.transaction.entries.account',
];

@Injectable()
export class TypeOrmLoanRepository extends LoanRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findByUser(userId: string): Promise<Loan[]> {
    const entities = await this.txManager.getManager().find(LoanEntity, {
      where: { userId },
      relations: LOAN_RELATIONS,
      order: { createdAt: 'DESC' },
    });
    return entities.map((entity) => LoanMapper.toDomain(entity));
  }

  async findById(loanId: string, userId: string): Promise<Loan | null> {
    const entity = await this.txManager.getManager().findOne(LoanEntity, {
      where: { id: loanId, userId },
      relations: LOAN_RELATIONS,
    });
    return entity ? LoanMapper.toDomain(entity) : null;
  }

  async findLoanTransactionRefs(userId: string, loanId?: string): Promise<LoanTransactionRef[]> {
    const entities = await this.txManager.getManager().find(TransactionEntity, {
      where: loanId
        ? { userId, originModule: 'LOAN', originEntityId: loanId }
        : { userId, originModule: 'LOAN' },
      select: ['id', 'originEntityId'],
    });
    return entities.map((tx) => ({
      id: tx.id,
      originEntityId: tx.originEntityId ?? null,
    }));
  }

  async setTransactionOriginEntityId(transactionId: string, originEntityId: string): Promise<void> {
    await this.txManager
      .getManager()
      .update(TransactionEntity, { id: transactionId }, { originEntityId });
  }

  async createLoan(input: CreateLoanRecordInput): Promise<Loan> {
    const manager = this.txManager.getManager();
    const created = manager.create(LoanEntity, {
      userId: input.userId,
      name: input.name,
      currencyId: input.currencyId,
      initialPrincipal: input.initialPrincipal,
      annualRate: input.annualRate,
      isEstimated: Boolean(input.isEstimated),
      calculatorMetaJson: input.calculatorMetaJson ?? null,
      openingDate: input.openingDate,
      startInstallmentNumber: input.startInstallmentNumber,
      totalInstallmentsCount: input.totalInstallmentsCount,
      liabilityAccountId: input.liabilityAccountId,
      defaultPaymentAccountId: input.defaultPaymentAccountId,
      initialTransactionId: input.initialTransactionId,
      status: input.status,
    });
    const saved = await manager.save(LoanEntity, created);
    return LoanMapper.toDomain(saved);
  }

  async updateLoan(loanId: string, userId: string, patch: UpdateLoanRecordInput): Promise<void> {
    await this.txManager.getManager().update(LoanEntity, { id: loanId, userId }, patch);
  }

  async saveChargeColumn(input: SaveLoanChargeColumnInput): Promise<LoanChargeColumn> {
    const manager = this.txManager.getManager();
    const entity = manager.create(LoanChargeColumnEntity, {
      ...(input.id ? { id: input.id } : {}),
      loanId: input.loanId,
      name: input.name,
      expenseAccountId: input.expenseAccountId,
      isActive: input.isActive,
      sortOrder: input.sortOrder,
      chargeKind: input.chargeKind ?? 'fixed',
      ruleValue: input.ruleValue ?? 0,
      includedInPayment: Boolean(input.includedInPayment),
    });
    const saved = await manager.save(LoanChargeColumnEntity, entity);
    return LoanMapper.toDomainChargeColumn(saved);
  }

  async deleteChargeColumn(columnId: string): Promise<void> {
    await this.txManager.getManager().delete(LoanChargeColumnEntity, { id: columnId });
  }

  async saveInstallments(inputs: SaveLoanInstallmentInput[]): Promise<LoanInstallment[]> {
    if (inputs.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const entities = inputs.map((input) =>
      manager.create(LoanInstallmentEntity, {
        ...(input.id ? { id: input.id } : {}),
        loanId: input.loanId,
        installmentNumber: input.installmentNumber,
        dueDate: input.dueDate,
        principalAmount: input.principalAmount,
        chargesJson: input.chargesJson,
        manualOverridesJson: input.manualOverridesJson ?? [],
      }),
    );
    const saved = await manager.save(LoanInstallmentEntity, entities);
    return saved.map((inst) => LoanMapper.toDomainInstallment(inst));
  }

  async deleteInstallments(installmentIds: string[]): Promise<void> {
    if (installmentIds.length === 0) {
      return;
    }
    await this.txManager.getManager().delete(LoanInstallmentEntity, installmentIds);
  }

  async findInstallmentWithLoan(installmentId: string): Promise<LoanInstallmentWithParent | null> {
    const entity = await this.txManager.getManager().findOne(LoanInstallmentEntity, {
      where: { id: installmentId },
      relations: [
        'loan',
        'loan.currency',
        'loan.chargeColumns',
        'allocations',
        'allocations.transaction',
      ],
    });
    if (!entity || !entity.loan) {
      return null;
    }
    return LoanMapper.toDomainInstallmentWithParent(entity);
  }

  async findInstallmentsByLoanId(loanId: string): Promise<LoanInstallment[]> {
    const entities = await this.txManager.getManager().find(LoanInstallmentEntity, {
      where: { loanId },
      relations: ['allocations', 'allocations.transaction'],
    });
    return entities.map((entity) => LoanMapper.toDomainInstallment(entity));
  }

  async createPaymentAllocation(
    input: CreateLoanPaymentAllocationInput,
  ): Promise<LoanPaymentAllocation> {
    const manager = this.txManager.getManager();
    const entity = manager.create(LoanPaymentAllocationEntity, {
      installmentId: input.installmentId,
      transactionId: input.transactionId,
      principalJournalEntryId: input.principalJournalEntryId,
      allocatedPrincipal: input.allocatedPrincipal,
      allocatedChargesJson: input.allocatedChargesJson,
      extraChargesJson: input.extraChargesJson,
      principalAdjustmentsJson: input.principalAdjustmentsJson,
      paidAt: input.paidAt,
    });
    const saved = await manager.save(LoanPaymentAllocationEntity, entity);
    return LoanMapper.toDomainAllocation(saved);
  }

  async findAllocationWithLoan(allocationId: string): Promise<LoanAllocationWithParent | null> {
    const entity = await this.txManager.getManager().findOne(LoanPaymentAllocationEntity, {
      where: { id: allocationId },
      relations: [
        'installment',
        'installment.loan',
        'installment.loan.currency',
        'installment.loan.chargeColumns',
      ],
    });
    if (!entity || !entity.installment || !entity.installment.loan) {
      return null;
    }
    return LoanMapper.toDomainAllocationWithParent(entity);
  }

  async deletePaymentAllocation(allocationId: string): Promise<void> {
    await this.txManager.getManager().delete(LoanPaymentAllocationEntity, { id: allocationId });
  }

  async findActiveCashFlowInstallments(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<LoanInstallmentWithParent[]> {
    const entities = await this.txManager
      .getManager()
      .createQueryBuilder(LoanInstallmentEntity, 'inst')
      .innerJoinAndSelect('inst.loan', 'loan')
      .leftJoinAndSelect('loan.currency', 'currency')
      .leftJoinAndSelect('loan.initialTransaction', 'initialTx')
      .leftJoinAndSelect('loan.chargeColumns', 'chargeColumns')
      .leftJoinAndSelect('inst.allocations', 'allocations')
      .leftJoinAndSelect('allocations.transaction', 'allocTx')
      .where('loan.userId = :userId', { userId })
      .andWhere('loan.status = :status', { status: 'ACTIVE' })
      .andWhere('inst.dueDate >= :startDate', { startDate })
      .andWhere('inst.dueDate <= :endDate', { endDate })
      .orderBy('inst.dueDate', 'ASC')
      .addOrderBy('inst.installmentNumber', 'ASC')
      .getMany();

    return entities
      .filter((entity) => Boolean(entity.loan))
      .map((entity) => LoanMapper.toDomainInstallmentWithParent(entity));
  }

  async deleteLoanGraph(
    userId: string,
    loanId: string,
    liabilityAccountId: string,
    deleteTransactions?: () => Promise<void>,
  ): Promise<void> {
    const manager = this.txManager.getManager();
    await manager.delete(LoanInstallmentEntity, { loanId });
    await manager.delete(LoanChargeColumnEntity, { loanId });
    await manager.delete(LoanEntity, { id: loanId, userId });

    if (deleteTransactions) {
      await deleteTransactions();
    }

    await manager.delete(AccountPeriodBalanceEntity, { accountId: liabilityAccountId });
    await manager.query(`DELETE FROM "budget_items" WHERE "account_id" = $1`, [liabilityAccountId]);
    await manager.delete(AccountEntity, { id: liabilityAccountId, userId });
  }
}
