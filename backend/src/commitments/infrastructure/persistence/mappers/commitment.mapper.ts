import {
  Commitment,
  CommitmentInitialTransactionSummary,
  CommitmentInstallment,
  CommitmentSettlement,
  Contact,
} from '../../../domain/models/commitment.model';
import { CommitmentEntity } from '../entities/commitment.entity';
import { CommitmentInstallmentEntity } from '../entities/commitment-installment.entity';
import { CommitmentSettlementEntity } from '../entities/commitment-settlement.entity';
import { ContactEntity } from '../entities/contact.entity';

export class CommitmentPersistenceMapper {
  static toDomainContact(entity: ContactEntity): Contact {
    return new Contact(
      entity.id,
      entity.userId,
      entity.name,
      entity.notes ?? null,
      entity.createdAt,
    );
  }

  static toDomainSettlement(entity: CommitmentSettlementEntity): CommitmentSettlement {
    return new CommitmentSettlement(
      entity.id,
      entity.installmentId,
      entity.transactionId,
      entity.journalEntryId,
      entity.settlementType,
      Number(entity.amount),
      String(entity.settledAt),
      entity.createdAt,
      entity.journalEntry?.accountId ?? null,
      entity.journalEntry?.account?.name ?? null,
    );
  }

  static toDomainInstallment(entity: CommitmentInstallmentEntity): CommitmentInstallment {
    const settlements = Array.isArray(entity.settlements)
      ? entity.settlements.map((s) => CommitmentPersistenceMapper.toDomainSettlement(s))
      : [];
    return new CommitmentInstallment(
      entity.id,
      entity.commitmentId,
      entity.installmentNumber,
      entity.dueDate ? String(entity.dueDate) : null,
      Number(entity.amount),
      settlements,
    );
  }

  static toDomainCommitment(entity: CommitmentEntity): Commitment {
    const installments = Array.isArray(entity.installments)
      ? entity.installments.map((inst) => CommitmentPersistenceMapper.toDomainInstallment(inst))
      : [];

    const initialTransaction: CommitmentInitialTransactionSummary | null = entity.initialTransaction
      ? {
          id: entity.initialTransaction.id,
          accountingDate: String(entity.initialTransaction.accountingDate),
          description: entity.initialTransaction.description,
          entries: (entity.initialTransaction.entries || []).map((e) => ({
            accountId: e.accountId,
            accountName: e.account?.name || 'Cuenta',
            entryType: e.entryType,
            amount: Number(e.amountBase || e.amount),
          })),
        }
      : null;

    return new Commitment(
      entity.id,
      entity.userId,
      entity.contactId,
      entity.direction,
      entity.originType,
      entity.description,
      entity.notes ?? null,
      Number(entity.totalAmount),
      entity.categoryAccountId ?? null,
      entity.cashAccountId ?? null,
      entity.controlAccountId,
      entity.initialTransactionId,
      entity.createdAt,
      installments,
      entity.contact?.name || 'Contacto',
      entity.categoryAccount?.name ?? null,
      entity.cashAccount?.name ?? null,
      entity.controlAccount?.name || 'Cuenta de Control',
      initialTransaction,
    );
  }
}
