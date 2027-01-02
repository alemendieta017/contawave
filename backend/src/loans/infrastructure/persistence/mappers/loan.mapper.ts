import {
  Loan,
  LoanAllocationWithParent,
  LoanChargeColumn,
  LoanExtraCharge,
  LoanInstallment,
  LoanInstallmentWithParent,
  LoanPaymentAllocation,
} from '../../../domain/models/loan.model';
import { LoanChargeColumnEntity } from '../entities/loan-charge-column.entity';
import { LoanInstallmentEntity } from '../entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from '../entities/loan-payment-allocation.entity';
import { LoanEntity } from '../entities/loan.entity';

export class LoanMapper {
  static toDomainChargeColumn(entity: LoanChargeColumnEntity): LoanChargeColumn {
    return {
      id: entity.id,
      loanId: entity.loanId,
      name: entity.name,
      expenseAccountId: entity.expenseAccountId,
      expenseAccountName: entity.expenseAccount?.name ?? null,
      isActive: entity.isActive !== false,
      sortOrder: Number(entity.sortOrder ?? 0),
      chargeKind: entity.chargeKind ?? 'fixed',
      ruleValue: Number(entity.ruleValue ?? 0),
      includedInPayment: Boolean(entity.includedInPayment),
      createdAt: entity.createdAt,
    };
  }

  static toDomainAllocation(
    entity: LoanPaymentAllocationEntity,
    chargeColumns?: LoanChargeColumn[],
  ): LoanPaymentAllocation {
    const entries = entity.transaction?.entries;
    const creditEntry = Array.isArray(entries)
      ? entries.find((e) => e.entryType === 'CREDIT')
      : undefined;

    const extraChargesJson: LoanExtraCharge[] = Array.isArray(entity.extraChargesJson)
      ? entity.extraChargesJson.map((ec) => {
          const matchingEntry = Array.isArray(entries)
            ? entries.find((e) => e.entryType === 'DEBIT' && e.accountId === ec.expenseAccountId)
            : undefined;
          const knownCol = chargeColumns?.find((c) => c.expenseAccountId === ec.expenseAccountId);
          return {
            label: ec.label,
            expenseAccountId: ec.expenseAccountId,
            expenseAccountName:
              matchingEntry?.account?.name ?? knownCol?.expenseAccountName ?? null,
            amount: Number(ec.amount || 0),
          };
        })
      : [];

    return {
      id: entity.id,
      installmentId: entity.installmentId,
      transactionId: entity.transactionId,
      principalJournalEntryId: entity.principalJournalEntryId ?? null,
      allocatedPrincipal: Number(entity.allocatedPrincipal || 0),
      allocatedChargesJson: entity.allocatedChargesJson || {},
      extraChargesJson,
      principalAdjustmentsJson: Array.isArray(entity.principalAdjustmentsJson)
        ? entity.principalAdjustmentsJson
        : [],
      paidAt: String(entity.paidAt),
      paymentAccountId: creditEntry?.accountId ?? null,
      paymentAccountName: creditEntry?.account?.name ?? null,
      createdAt: entity.createdAt,
    };
  }

  static toDomainInstallment(
    entity: LoanInstallmentEntity,
    chargeColumns?: LoanChargeColumn[],
  ): LoanInstallment {
    return {
      id: entity.id,
      loanId: entity.loanId,
      installmentNumber: Number(entity.installmentNumber),
      dueDate: String(entity.dueDate),
      principalAmount: Number(entity.principalAmount || 0),
      chargesJson: entity.chargesJson || {},
      manualOverridesJson: Array.isArray(entity.manualOverridesJson)
        ? entity.manualOverridesJson
        : [],
      allocations: Array.isArray(entity.allocations)
        ? entity.allocations.map((a) => LoanMapper.toDomainAllocation(a, chargeColumns))
        : [],
      createdAt: entity.createdAt,
    };
  }

  static toDomain(entity: LoanEntity): Loan {
    const chargeColumns = Array.isArray(entity.chargeColumns)
      ? entity.chargeColumns.map((col) => LoanMapper.toDomainChargeColumn(col))
      : [];

    const installments = Array.isArray(entity.installments)
      ? entity.installments.map((inst) => LoanMapper.toDomainInstallment(inst, chargeColumns))
      : [];

    return {
      id: entity.id,
      userId: entity.userId,
      name: entity.name,
      currencyId: entity.currencyId,
      currency: entity.currency
        ? {
            id: entity.currency.id,
            code: entity.currency.code,
            symbol: entity.currency.symbol,
            decimalPlaces: Number(entity.currency.decimalPlaces ?? 0),
            rateToBase: Number(entity.currency.rateToBase ?? 1),
          }
        : null,
      initialPrincipal: Number(entity.initialPrincipal || 0),
      annualRate: Number(entity.annualRate || 0),
      isEstimated: Boolean(entity.isEstimated),
      calculatorMetaJson: entity.calculatorMetaJson ?? null,
      openingDate: String(entity.openingDate),
      startInstallmentNumber: Number(entity.startInstallmentNumber),
      totalInstallmentsCount: Number(entity.totalInstallmentsCount),
      liabilityAccountId: entity.liabilityAccountId,
      liabilityAccountName: entity.liabilityAccount?.name ?? null,
      defaultPaymentAccountId: entity.defaultPaymentAccountId ?? null,
      defaultPaymentAccountName: entity.defaultPaymentAccount?.name ?? null,
      initialTransactionId: entity.initialTransactionId,
      initialTransaction: entity.initialTransaction
        ? {
            id: entity.initialTransaction.id,
            accountingDate: String(entity.initialTransaction.accountingDate),
            description: entity.initialTransaction.description,
            entries: Array.isArray(entity.initialTransaction.entries)
              ? entity.initialTransaction.entries.map((e) => ({
                  accountId: e.accountId,
                  accountName: e.account?.name || 'Cuenta',
                  entryType: e.entryType,
                  amount: Number(e.amountBase || e.amount),
                }))
              : [],
          }
        : null,
      status: entity.status,
      chargeColumns,
      installments,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  static toDomainInstallmentWithParent(entity: LoanInstallmentEntity): LoanInstallmentWithParent {
    const loan = LoanMapper.toDomain(entity.loan);
    const base = LoanMapper.toDomainInstallment(entity, loan.chargeColumns);
    return {
      ...base,
      loan,
    };
  }

  static toDomainAllocationWithParent(
    entity: LoanPaymentAllocationEntity,
  ): LoanAllocationWithParent {
    const loan = LoanMapper.toDomain(entity.installment.loan);
    const allocation = LoanMapper.toDomainAllocation(entity, loan.chargeColumns);
    const installment = LoanMapper.toDomainInstallment(entity.installment, loan.chargeColumns);
    return {
      ...allocation,
      installment: {
        ...installment,
        loan,
      },
    };
  }
}
