import {
  CommitmentDto,
  CommitmentInstallmentDto,
  CommitmentSettlementDto,
} from '@sistema-contable/shared';
import { deriveCommitmentView, roundMoney } from '../../domain/calculators/commitment-calculator';
import { Commitment } from '../../domain/models/commitment.model';

export function mapCommitmentToDto(commitment: Commitment, todayIso: string): CommitmentDto {
  const view = deriveCommitmentView(commitment, todayIso);

  const mappedInstallments: CommitmentInstallmentDto[] = view.installments.map((instView) => {
    const inst = instView.installment;
    const settlements: CommitmentSettlementDto[] = instView.settlements.map((sView) => {
      const s = sView.settlement;
      return {
        id: s.id,
        installmentId: s.installmentId,
        transactionId: s.transactionId,
        journalEntryId: s.journalEntryId,
        settlementType: s.settlementType,
        amount: sView.amount,
        settledAt: sView.settledAt,
        createdAt:
          s.createdAt instanceof Date
            ? s.createdAt.toISOString()
            : String(s.createdAt || sView.settledAt),
        cashAccountId: sView.cashAccountId,
        cashAccountName: sView.cashAccountName,
      };
    });

    return {
      id: inst.id,
      commitmentId: inst.commitmentId,
      installmentNumber: inst.installmentNumber,
      dueDate: inst.dueDate ? String(inst.dueDate) : null,
      amount: instView.amount,
      settledAmount: instView.settledAmount,
      pendingAmount: instView.pendingAmount,
      status: instView.status,
      settlements,
    };
  });

  const initialTransaction = commitment.initialTransaction
    ? {
        id: commitment.initialTransaction.id,
        accountingDate: String(commitment.initialTransaction.accountingDate),
        description: commitment.initialTransaction.description,
        entries: (commitment.initialTransaction.entries || []).map((e) => ({
          accountId: e.accountId,
          accountName: e.accountName || 'Cuenta',
          entryType: e.entryType,
          amount: roundMoney(Number(e.amount)),
        })),
      }
    : null;

  return {
    id: commitment.id,
    contactId: commitment.contactId,
    contactName: commitment.contactName || 'Contacto',
    direction: commitment.direction,
    originType: commitment.originType,
    originBadgeText: view.originBadgeText,
    description: commitment.description,
    notes: commitment.notes ?? null,
    totalAmount: view.totalAmount,
    settledAmount: view.settledAmount,
    pendingAmount: view.pendingAmount,
    status: view.status,
    hasNoDateInstallments: view.hasNoDateInstallments,
    nextDueDate: view.nextDueDate,
    categoryAccountId: commitment.categoryAccountId ?? null,
    categoryAccountName: commitment.categoryAccountName ?? null,
    cashAccountId: commitment.cashAccountId ?? null,
    cashAccountName: commitment.cashAccountName ?? null,
    controlAccountId: commitment.controlAccountId,
    controlAccountName: commitment.controlAccountName || 'Cuenta de Control',
    initialTransactionId: commitment.initialTransactionId,
    initialTransaction,
    createdAt:
      commitment.createdAt instanceof Date
        ? commitment.createdAt.toISOString()
        : String(commitment.createdAt || ''),
    installments: mappedInstallments,
  };
}
