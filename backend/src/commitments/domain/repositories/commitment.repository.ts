import {
  CommitmentFlowDirection,
  CommitmentOriginType,
  SettlementType,
} from '@sistema-contable/shared';
import {
  Commitment,
  CommitmentInstallment,
  CommitmentSettlement,
  ScheduledCommitmentInstallment,
} from '../models/commitment.model';

export interface CreateCommitmentInput {
  userId: string;
  contactId: string;
  direction: CommitmentFlowDirection;
  originType: CommitmentOriginType;
  description: string;
  notes: string | null;
  totalAmount: number;
  categoryAccountId: string | null;
  cashAccountId: string | null;
  controlAccountId: string;
  initialTransactionId: string;
  installments: Array<{
    installmentNumber: number;
    dueDate: string | null;
    amount: number;
  }>;
}

export interface CreateCommitmentInstallmentInput {
  commitmentId: string;
  installmentNumber: number;
  dueDate: string | null;
  amount: number;
}

export interface CreateCommitmentSettlementInput {
  installmentId: string;
  transactionId: string;
  journalEntryId: string;
  settlementType: SettlementType;
  amount: number;
  settledAt: string;
}

export interface InstallmentWithCommitment {
  installment: CommitmentInstallment;
  commitment: Commitment;
}

export interface SettlementWithCommitment {
  settlement: CommitmentSettlement;
  commitmentId: string;
  userId: string;
}

export abstract class CommitmentRepository {
  abstract findAllByUserWithDetails(userId: string): Promise<Commitment[]>;
  abstract findByIdWithDetails(id: string, userId: string): Promise<Commitment | null>;
  abstract findByUserForContactStats(userId: string, contactId?: string): Promise<Commitment[]>;
  abstract countByContact(userId: string, contactId: string): Promise<number>;
  abstract createCommitment(input: CreateCommitmentInput): Promise<Commitment>;
  abstract saveCommitment(commitment: Commitment): Promise<Commitment>;
  abstract updateInitialTransactionDescription(
    transactionId: string,
    userId: string,
    description: string,
  ): Promise<void>;
  abstract deleteCommitmentGraph(commitmentId: string, userId: string): Promise<void>;

  abstract findInstallmentByIdWithDetails(
    installmentId: string,
  ): Promise<InstallmentWithCommitment | null>;
  abstract findInstallmentsByCommitment(commitmentId: string): Promise<CommitmentInstallment[]>;
  abstract createInstallment(
    input: CreateCommitmentInstallmentInput,
  ): Promise<CommitmentInstallment>;
  abstract saveInstallment(installment: CommitmentInstallment): Promise<CommitmentInstallment>;
  abstract saveInstallments(
    installments: CommitmentInstallment[],
  ): Promise<CommitmentInstallment[]>;
  abstract updateInstallmentDueDate(installmentId: string, dueDate: string | null): Promise<void>;
  abstract deleteInstallmentAndSettlements(
    installmentId: string,
    commitmentId: string,
  ): Promise<void>;

  abstract findSettlementByIdWithCommitment(
    settlementId: string,
  ): Promise<SettlementWithCommitment | null>;
  abstract createSettlement(input: CreateCommitmentSettlementInput): Promise<CommitmentSettlement>;
  abstract deleteSettlement(settlementId: string): Promise<void>;

  abstract findScheduledInstallments(
    userId: string,
    startDate: string,
    endDate: string,
  ): Promise<ScheduledCommitmentInstallment[]>;
}
