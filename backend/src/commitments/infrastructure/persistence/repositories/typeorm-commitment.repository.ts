import { Injectable } from '@nestjs/common';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
  ScheduledCommitmentInstallment,
} from '../../../domain/models/commitment.model';
import {
  CommitmentRepository,
  CreateCommitmentInput,
  CreateCommitmentInstallmentInput,
  CreateCommitmentSettlementInput,
  InstallmentWithCommitment,
  SettlementWithCommitment,
} from '../../../domain/repositories/commitment.repository';
import { CommitmentInstallmentEntity } from '../entities/commitment-installment.entity';
import { CommitmentSettlementEntity } from '../entities/commitment-settlement.entity';
import { CommitmentEntity } from '../entities/commitment.entity';
import { CommitmentPersistenceMapper } from '../mappers/commitment.mapper';

const COMMITMENT_RELATIONS = [
  'contact',
  'categoryAccount',
  'cashAccount',
  'controlAccount',
  'initialTransaction',
  'initialTransaction.entries',
  'initialTransaction.entries.account',
  'installments',
  'installments.settlements',
  'installments.settlements.transaction',
  'installments.settlements.journalEntry',
  'installments.settlements.journalEntry.account',
];

@Injectable()
export class TypeOrmCommitmentRepository extends CommitmentRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findAllByUserWithDetails(userId: string): Promise<Commitment[]> {
    const entities = await this.txManager.getManager().find(CommitmentEntity, {
      where: { userId },
      relations: COMMITMENT_RELATIONS,
      order: { createdAt: 'DESC' },
    });
    return entities.map((e) => CommitmentPersistenceMapper.toDomainCommitment(e));
  }

  async findByIdWithDetails(id: string, userId: string): Promise<Commitment | null> {
    const entity = await this.txManager.getManager().findOne(CommitmentEntity, {
      where: { id, userId },
      relations: COMMITMENT_RELATIONS,
    });
    return entity ? CommitmentPersistenceMapper.toDomainCommitment(entity) : null;
  }

  async findByUserForContactStats(userId: string, contactId?: string): Promise<Commitment[]> {
    const entities = await this.txManager.getManager().find(CommitmentEntity, {
      where: contactId ? { userId, contactId } : { userId },
      relations: [
        'initialTransaction',
        'installments',
        'installments.settlements',
        'installments.settlements.transaction',
      ],
    });
    return entities.map((e) => CommitmentPersistenceMapper.toDomainCommitment(e));
  }

  async countByContact(userId: string, contactId: string): Promise<number> {
    return this.txManager.getManager().count(CommitmentEntity, {
      where: { userId, contactId },
    });
  }

  async createCommitment(input: CreateCommitmentInput): Promise<Commitment> {
    const manager = this.txManager.getManager();
    const commitment = manager.create(CommitmentEntity, {
      userId: input.userId,
      contactId: input.contactId,
      direction: input.direction,
      originType: input.originType,
      description: input.description,
      notes: input.notes ?? null,
      totalAmount: input.totalAmount,
      categoryAccountId: input.categoryAccountId,
      cashAccountId: input.cashAccountId,
      controlAccountId: input.controlAccountId,
      initialTransactionId: input.initialTransactionId,
    });
    const savedCommitment = await manager.save(CommitmentEntity, commitment);

    await manager.update(
      TransactionEntity,
      { id: input.initialTransactionId },
      { originEntityId: savedCommitment.id },
    );

    const installmentEntities = input.installments.map((row) =>
      manager.create(CommitmentInstallmentEntity, {
        commitmentId: savedCommitment.id,
        installmentNumber: row.installmentNumber,
        dueDate: row.dueDate ?? null,
        amount: row.amount,
      }),
    );
    savedCommitment.installments = await manager.save(
      CommitmentInstallmentEntity,
      installmentEntities,
    );

    return CommitmentPersistenceMapper.toDomainCommitment(savedCommitment);
  }

  async saveCommitment(commitment: Commitment): Promise<Commitment> {
    const manager = this.txManager.getManager();
    const entity = await manager.findOne(CommitmentEntity, {
      where: { id: commitment.id, userId: commitment.userId },
    });
    if (!entity) {
      throw new Error(`Commitment ${commitment.id} not found`);
    }
    entity.contactId = commitment.contactId;
    entity.originType = commitment.originType;
    entity.description = commitment.description;
    entity.notes = commitment.notes ?? null;
    entity.totalAmount = commitment.totalAmount;
    entity.categoryAccountId = commitment.categoryAccountId;
    entity.cashAccountId = commitment.cashAccountId;
    const saved = await manager.save(CommitmentEntity, entity);
    return CommitmentPersistenceMapper.toDomainCommitment(saved);
  }

  async updateInitialTransactionDescription(
    transactionId: string,
    userId: string,
    description: string,
  ): Promise<void> {
    await this.txManager
      .getManager()
      .update(TransactionEntity, { id: transactionId, userId }, { description });
  }

  async deleteCommitmentGraph(commitmentId: string, userId: string): Promise<void> {
    const manager = this.txManager.getManager();
    await manager.delete(CommitmentInstallmentEntity, { commitmentId });
    await manager.delete(CommitmentEntity, { id: commitmentId, userId });
  }

  async findInstallmentByIdWithDetails(
    installmentId: string,
  ): Promise<InstallmentWithCommitment | null> {
    const entity = await this.txManager.getManager().findOne(CommitmentInstallmentEntity, {
      where: { id: installmentId },
      relations: [
        'commitment',
        'commitment.contact',
        'commitment.installments',
        'settlements',
        'settlements.transaction',
      ],
    });
    if (!entity || !entity.commitment) {
      return null;
    }
    return {
      installment: CommitmentPersistenceMapper.toDomainInstallment(entity),
      commitment: CommitmentPersistenceMapper.toDomainCommitment(entity.commitment),
    };
  }

  async findInstallmentsByCommitment(commitmentId: string): Promise<CommitmentInstallment[]> {
    const entities = await this.txManager.getManager().find(CommitmentInstallmentEntity, {
      where: { commitmentId },
    });
    return entities.map((e) => CommitmentPersistenceMapper.toDomainInstallment(e));
  }

  async createInstallment(input: CreateCommitmentInstallmentInput): Promise<CommitmentInstallment> {
    const manager = this.txManager.getManager();
    const entity = manager.create(CommitmentInstallmentEntity, {
      commitmentId: input.commitmentId,
      installmentNumber: input.installmentNumber,
      dueDate: input.dueDate ?? null,
      amount: input.amount,
    });
    const saved = await manager.save(CommitmentInstallmentEntity, entity);
    return CommitmentPersistenceMapper.toDomainInstallment(saved);
  }

  async saveInstallment(installment: CommitmentInstallment): Promise<CommitmentInstallment> {
    const manager = this.txManager.getManager();
    const entity = await manager.findOne(CommitmentInstallmentEntity, {
      where: { id: installment.id, commitmentId: installment.commitmentId },
    });
    if (!entity) {
      throw new Error(`Installment ${installment.id} not found`);
    }
    entity.installmentNumber = installment.installmentNumber;
    entity.dueDate = installment.dueDate ?? null;
    entity.amount = installment.amount;
    const saved = await manager.save(CommitmentInstallmentEntity, entity);
    return CommitmentPersistenceMapper.toDomainInstallment(saved);
  }

  async saveInstallments(installments: CommitmentInstallment[]): Promise<CommitmentInstallment[]> {
    if (installments.length === 0) {
      return [];
    }
    const manager = this.txManager.getManager();
    const savedList: CommitmentInstallment[] = [];
    for (const inst of installments) {
      const entity = await manager.findOne(CommitmentInstallmentEntity, {
        where: { id: inst.id, commitmentId: inst.commitmentId },
      });
      if (entity) {
        entity.installmentNumber = inst.installmentNumber;
        entity.dueDate = inst.dueDate ?? null;
        entity.amount = inst.amount;
        const saved = await manager.save(CommitmentInstallmentEntity, entity);
        savedList.push(CommitmentPersistenceMapper.toDomainInstallment(saved));
      }
    }
    return savedList;
  }

  async updateInstallmentDueDate(installmentId: string, dueDate: string | null): Promise<void> {
    await this.txManager
      .getManager()
      .update(CommitmentInstallmentEntity, { id: installmentId }, { dueDate });
  }

  async deleteInstallmentAndSettlements(
    installmentId: string,
    commitmentId: string,
  ): Promise<void> {
    const manager = this.txManager.getManager();
    await manager.delete(CommitmentSettlementEntity, { installmentId });
    await manager.delete(CommitmentInstallmentEntity, { id: installmentId, commitmentId });
  }

  async findSettlementByIdWithCommitment(
    settlementId: string,
  ): Promise<SettlementWithCommitment | null> {
    const entity = await this.txManager.getManager().findOne(CommitmentSettlementEntity, {
      where: { id: settlementId },
      relations: ['installment', 'installment.commitment'],
    });
    if (!entity || !entity.installment?.commitment) {
      return null;
    }
    return {
      settlement: CommitmentPersistenceMapper.toDomainSettlement(entity),
      commitmentId: entity.installment.commitmentId,
      userId: entity.installment.commitment.userId,
    };
  }

  async createSettlement(input: CreateCommitmentSettlementInput): Promise<CommitmentSettlement> {
    const manager = this.txManager.getManager();
    const entity = manager.create(CommitmentSettlementEntity, {
      installmentId: input.installmentId,
      transactionId: input.transactionId,
      journalEntryId: input.journalEntryId,
      settlementType: input.settlementType,
      amount: input.amount,
      settledAt: input.settledAt,
    });
    const saved = await manager.save(CommitmentSettlementEntity, entity);
    return CommitmentPersistenceMapper.toDomainSettlement(saved);
  }

  async deleteSettlement(settlementId: string): Promise<void> {
    await this.txManager.getManager().delete(CommitmentSettlementEntity, { id: settlementId });
  }

  async findScheduledInstallments(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<ScheduledCommitmentInstallment[]> {
    const installments = await this.txManager
      .getManager()
      .createQueryBuilder(CommitmentInstallmentEntity, 'inst')
      .innerJoinAndSelect('inst.commitment', 'commitment')
      .leftJoinAndSelect('commitment.initialTransaction', 'initialTx')
      .leftJoinAndSelect('commitment.contact', 'contact')
      .leftJoinAndSelect('inst.settlements', 'settlements')
      .leftJoinAndSelect('settlements.transaction', 'settlementTx')
      .where('commitment.userId = :userId', { userId })
      .andWhere('inst.dueDate IS NOT NULL')
      .andWhere('inst.dueDate >= :startDate', { startDate })
      .andWhere('inst.dueDate <= :endDate', { endDate })
      .orderBy('inst.dueDate', 'ASC')
      .getMany();

    const records: ScheduledCommitmentInstallment[] = [];
    for (const inst of installments) {
      if (!inst.commitment) {
        continue;
      }
      records.push({
        id: inst.id,
        commitmentId: inst.commitment.id,
        installmentNumber: inst.installmentNumber,
        dueDate: inst.dueDate ? String(inst.dueDate) : null,
        amount: Number(inst.amount),
        settlements: (inst.settlements || []).map((s) =>
          CommitmentPersistenceMapper.toDomainSettlement(s),
        ),
        commitmentDirection: inst.commitment.direction,
        commitmentDescription: inst.commitment.description,
        commitmentCategoryAccountId: inst.commitment.categoryAccountId ?? null,
        commitmentControlAccountId: inst.commitment.controlAccountId,
        commitmentContactId: inst.commitment.contactId,
        commitmentContactName: inst.commitment.contact?.name || 'Contacto',
      });
    }

    return records;
  }
}
