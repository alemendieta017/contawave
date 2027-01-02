import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallment,
  CreditCardInstallmentPlan,
  CreditCardPaymentPlanItem,
  CreditCardStatement,
  CreditCardTransactionCycleOverride,
} from '../../../domain/models/credit-card.model';
import { CreditCardInstallmentPlanEntity } from '../entities/credit-card-installment-plan.entity';
import { CreditCardInstallmentEntity } from '../entities/credit-card-installment.entity';
import { CreditCardPaymentPlanEntity } from '../entities/credit-card-payment-plan.entity';
import { CreditCardStatementEntity } from '../entities/credit-card-statement.entity';
import { CreditCardTransactionCycleOverrideEntity } from '../entities/credit-card-transaction-cycle-override.entity';
import { CreditCardEntity } from '../entities/credit-card.entity';

export class CreditCardMapper {
  static statementToDomain(entity: CreditCardStatementEntity): CreditCardStatement {
    return {
      id: entity.id,
      creditCardId: entity.creditCardId,
      statementPeriod: entity.statementPeriod,
      closingDate: String(entity.closingDate),
      dueDate: String(entity.dueDate),
      nextClosingDate: entity.nextClosingDate ? String(entity.nextClosingDate) : null,
      nextDueDate: entity.nextDueDate ? String(entity.nextDueDate) : null,
      minimumPayment: entity.minimumPayment !== null ? Number(entity.minimumPayment) : null,
      closingChargesJson: Array.isArray(entity.closingChargesJson) ? entity.closingChargesJson : [],
      closingChargesTransactionId: entity.closingChargesTransactionId ?? null,
      balanceAdjustmentMetaJson: entity.balanceAdjustmentMetaJson ?? null,
      balanceAdjustmentTransactionId: entity.balanceAdjustmentTransactionId ?? null,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  static installmentToDomain(entity: CreditCardInstallmentEntity): CreditCardInstallment {
    return {
      id: entity.id,
      planId: entity.planId,
      installmentNumber: Number(entity.installmentNumber),
      targetStatementPeriod: entity.targetStatementPeriod,
      principalAmount: Number(entity.principalAmount),
      interestAmount: Number(entity.interestAmount ?? 0),
      interestTransactionId: entity.interestTransactionId ?? null,
      interestPostingState: entity.interestPostingState ?? 'PENDING',
      chargesJson: entity.chargesJson || {},
      manualOverridesJson: Array.isArray(entity.manualOverridesJson)
        ? entity.manualOverridesJson
        : [],
      chargesTransactionIdsJson: entity.chargesTransactionIdsJson || {},
      status: entity.status,
    };
  }

  static planToDomain(entity: CreditCardInstallmentPlanEntity): CreditCardInstallmentPlan {
    return {
      id: entity.id,
      creditCardId: entity.creditCardId,
      purchaseTransactionId: entity.purchaseTransactionId,
      description: entity.description,
      categoryAccountId: entity.categoryAccountId,
      categoryAccountName: entity.categoryAccount?.name ?? null,
      interestExpenseAccountId: entity.interestExpenseAccountId ?? null,
      interestExpenseAccountName: entity.interestExpenseAccount?.name ?? null,
      purchaseDate: String(entity.purchaseDate),
      totalCapital: Number(entity.totalCapital),
      startInstallmentNumber: Number(entity.startInstallmentNumber),
      installmentsCount: Number(entity.installmentsCount),
      withInterest: Boolean(entity.withInterest),
      annualRate: Number(entity.annualRate ?? 0),
      isEstimated: Boolean(entity.isEstimated),
      chargeRulesJson: Array.isArray(entity.chargeRulesJson) ? entity.chargeRulesJson : [],
      calculatorMetaJson: entity.calculatorMetaJson ?? null,
      isPreexisting: Boolean(entity.isPreexisting),
      status: entity.status,
      terminatedAtDate: entity.terminatedAtDate ? String(entity.terminatedAtDate) : null,
      terminatedStatementPeriod: entity.terminatedStatementPeriod ?? null,
      acceleratedCapitalAmount:
        entity.acceleratedCapitalAmount !== null ? Number(entity.acceleratedCapitalAmount) : null,
      refundedBilledCapital:
        entity.refundedBilledCapital !== null ? Number(entity.refundedBilledCapital) : null,
      decayFeeTransactionId: entity.decayFeeTransactionId ?? null,
      refundTransactionId: entity.refundTransactionId ?? null,
      installments: Array.isArray(entity.installments)
        ? entity.installments.map((inst) => CreditCardMapper.installmentToDomain(inst))
        : undefined,
      createdAt: entity.createdAt,
    };
  }

  static overrideToDomain(
    entity: CreditCardTransactionCycleOverrideEntity,
  ): CreditCardTransactionCycleOverride {
    return {
      id: entity.id,
      creditCardId: entity.creditCardId,
      transactionId: entity.transactionId,
      targetStatementPeriod: entity.targetStatementPeriod,
      createdAt: entity.createdAt,
    };
  }

  static paymentPlanItemToDomain(entity: CreditCardPaymentPlanEntity): CreditCardPaymentPlanItem {
    return {
      id: entity.id,
      creditCardId: entity.creditCardId,
      duePeriod: entity.duePeriod,
      plannedUsage: Number(entity.plannedUsage ?? 0),
      plannedPayment: entity.plannedPayment !== null ? Number(entity.plannedPayment) : null,
      updatedAt: entity.updatedAt,
    };
  }

  static toDomain(entity: CreditCardEntity): CreditCard {
    return {
      id: entity.id,
      userId: entity.userId,
      name: entity.name,
      currencyId: entity.currencyId,
      liabilityAccountId: entity.liabilityAccountId,
      defaultClosingDay: Number(entity.defaultClosingDay),
      defaultDueDay: Number(entity.defaultDueDay),
      creditLimit: entity.creditLimit !== null ? Number(entity.creditLimit) : null,
      openingDate: String(entity.openingDate),
      openingTransactionId: entity.openingTransactionId ?? null,
      status: entity.status,
      currency: entity.currency
        ? {
            id: entity.currency.id,
            code: entity.currency.code,
            symbol: entity.currency.symbol,
            decimalPlaces: Number(entity.currency.decimalPlaces ?? 0),
            rateToBase: Number(entity.currency.rateToBase ?? 1),
          }
        : undefined,
      liabilityAccount: entity.liabilityAccount
        ? {
            id: entity.liabilityAccount.id,
            name: entity.liabilityAccount.name,
            status: entity.liabilityAccount.status,
          }
        : undefined,
      statements: Array.isArray(entity.statements)
        ? entity.statements.map((st) => CreditCardMapper.statementToDomain(st))
        : undefined,
      installmentPlans: Array.isArray(entity.installmentPlans)
        ? entity.installmentPlans.map((plan) => CreditCardMapper.planToDomain(plan))
        : undefined,
      createdAt: entity.createdAt,
      updatedAt: entity.updatedAt,
    };
  }

  static transactionToInput(entity: TransactionEntity): CardLedgerTransactionInput {
    return {
      id: entity.id,
      userId: entity.userId,
      accountingDate: String(entity.accountingDate),
      description: entity.description,
      originModule: entity.originModule,
      originEntityId: entity.originEntityId ?? null,
      entries: (entity.entries || []).map((e) => ({
        accountId: e.accountId,
        entryType: e.entryType,
        amount: Number(e.amount ?? 0),
        amountBase: e.amountBase !== undefined ? Number(e.amountBase) : undefined,
        rateAtDate: e.rateAtDate !== undefined ? Number(e.rateAtDate) : undefined,
        account: e.account
          ? {
              name: e.account.name,
              isCashOrBank: Boolean(e.account.isCashOrBank),
              systemRole: e.account.systemRole ?? null,
            }
          : null,
      })),
    };
  }
}
