import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { AccountEntity } from '../../../../accounts/infrastructure/persistence/entities/account.entity';
import { JournalEntryEntity } from '../../../../ledger/infrastructure/persistence/entities/journal-entry.entity';
import { TransactionEntity } from '../../../../ledger/infrastructure/persistence/entities/transaction.entity';
import { TypeOrmTransactionManager } from '../../../../shared/infrastructure/database/typeorm-transaction-manager';
import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallment,
  CreditCardInstallmentPlan,
  CreditCardPaymentPlanItem,
  CreditCardStatement,
  CreditCardStatus,
  CreditCardTransactionCycleOverride,
} from '../../../domain/models/credit-card.model';
import {
  CreditCardRepository,
  NewCreditCardInput,
  SaveCreditCardCycleOverrideInput,
  SaveCreditCardInstallmentInput,
  SaveCreditCardInstallmentPlanInput,
  SaveCreditCardPaymentPlanItemInput,
  SaveCreditCardStatementInput,
} from '../../../domain/repositories/credit-card.repository';
import { CreditCardInstallmentPlanEntity } from '../entities/credit-card-installment-plan.entity';
import { CreditCardInstallmentEntity } from '../entities/credit-card-installment.entity';
import { CreditCardPaymentPlanEntity } from '../entities/credit-card-payment-plan.entity';
import { CreditCardStatementEntity } from '../entities/credit-card-statement.entity';
import { CreditCardTransactionCycleOverrideEntity } from '../entities/credit-card-transaction-cycle-override.entity';
import { CreditCardEntity } from '../entities/credit-card.entity';
import { CreditCardMapper } from '../mappers/credit-card.mapper';

const CARD_RELATIONS = [
  'currency',
  'liabilityAccount',
  'statements',
  'installmentPlans',
  'installmentPlans.installments',
  'installmentPlans.categoryAccount',
  'installmentPlans.interestExpenseAccount',
];

@Injectable()
export class TypeOrmCreditCardRepository extends CreditCardRepository {
  constructor(private readonly txManager: TypeOrmTransactionManager) {
    super();
  }

  async findById(id: string, userId: string): Promise<CreditCard | null> {
    const entity = await this.txManager.getManager().findOne(CreditCardEntity, {
      where: { id, userId },
      relations: CARD_RELATIONS,
    });
    return entity ? CreditCardMapper.toDomain(entity) : null;
  }

  async findByUser(userId: string, status?: CreditCardStatus): Promise<CreditCard[]> {
    const where = status ? { userId, status } : { userId };
    const entities =
      (await this.txManager.getManager().find(CreditCardEntity, {
        where,
        relations: CARD_RELATIONS,
        order: { createdAt: 'ASC' },
      })) || [];
    return entities.map((e) => CreditCardMapper.toDomain(e));
  }

  async saveCard(card: NewCreditCardInput): Promise<CreditCard> {
    const manager = this.txManager.getManager();
    const created = manager.create(CreditCardEntity, {
      ...(card.id ? { id: card.id } : {}),
      userId: card.userId,
      name: card.name,
      currencyId: card.currencyId,
      liabilityAccountId: card.liabilityAccountId,
      defaultClosingDay: card.defaultClosingDay,
      defaultDueDay: card.defaultDueDay,
      creditLimit: card.creditLimit,
      openingDate: card.openingDate,
      openingTransactionId: card.openingTransactionId,
      status: card.status,
    });
    const saved = await manager.save(CreditCardEntity, created);
    return CreditCardMapper.toDomain(saved);
  }

  async updateTransactionOrigin(txId: string, originEntityId: string): Promise<void> {
    await this.txManager.getManager().update(TransactionEntity, { id: txId }, { originEntityId });
  }

  async findStatement(
    creditCardId: string,
    statementPeriod: string,
  ): Promise<CreditCardStatement | null> {
    const entity = await this.txManager.getManager().findOne(CreditCardStatementEntity, {
      where: { creditCardId, statementPeriod },
    });
    return entity ? CreditCardMapper.statementToDomain(entity) : null;
  }

  async findStatementsByPeriods(
    creditCardId: string,
    periods: string[],
  ): Promise<CreditCardStatement[]> {
    if (periods.length === 0) return [];
    const entities =
      (await this.txManager.getManager().find(CreditCardStatementEntity, {
        where: { creditCardId, statementPeriod: In(periods) },
      })) || [];
    return entities.map((e) => CreditCardMapper.statementToDomain(e));
  }

  async findStatementsByCard(creditCardId: string): Promise<CreditCardStatement[]> {
    const entities =
      (await this.txManager.getManager().find(CreditCardStatementEntity, {
        where: { creditCardId },
      })) || [];
    return entities.map((e) => CreditCardMapper.statementToDomain(e));
  }

  async saveStatement(statement: SaveCreditCardStatementInput): Promise<CreditCardStatement> {
    const manager = this.txManager.getManager();
    const created = manager.create(CreditCardStatementEntity, {
      ...(statement.id ? { id: statement.id } : {}),
      creditCardId: statement.creditCardId,
      statementPeriod: statement.statementPeriod,
      closingDate: statement.closingDate,
      dueDate: statement.dueDate,
      nextClosingDate: statement.nextClosingDate,
      nextDueDate: statement.nextDueDate,
      minimumPayment: statement.minimumPayment,
      closingChargesJson: statement.closingChargesJson,
      closingChargesTransactionId: statement.closingChargesTransactionId,
      balanceAdjustmentMetaJson: statement.balanceAdjustmentMetaJson,
      balanceAdjustmentTransactionId: statement.balanceAdjustmentTransactionId,
      closedAt: statement.closedAt,
      closedByCatchup: statement.closedByCatchup,
      needsReview: statement.needsReview,
      lastClosedTotal: statement.lastClosedTotal,
    });
    const saved = await manager.save(CreditCardStatementEntity, created);
    return CreditCardMapper.statementToDomain(saved);
  }

  async saveStatements(statements: SaveCreditCardStatementInput[]): Promise<CreditCardStatement[]> {
    if (statements.length === 0) return [];
    const manager = this.txManager.getManager();
    const entities = statements.map((st) =>
      manager.create(CreditCardStatementEntity, {
        ...(st.id ? { id: st.id } : {}),
        creditCardId: st.creditCardId,
        statementPeriod: st.statementPeriod,
        closingDate: st.closingDate,
        dueDate: st.dueDate,
        nextClosingDate: st.nextClosingDate,
        nextDueDate: st.nextDueDate,
        minimumPayment: st.minimumPayment,
        closingChargesJson: st.closingChargesJson,
        closingChargesTransactionId: st.closingChargesTransactionId,
        balanceAdjustmentMetaJson: st.balanceAdjustmentMetaJson,
        balanceAdjustmentTransactionId: st.balanceAdjustmentTransactionId,
        closedAt: st.closedAt,
        closedByCatchup: st.closedByCatchup,
        needsReview: st.needsReview,
        lastClosedTotal: st.lastClosedTotal,
      }),
    );
    const saved = await manager.save(CreditCardStatementEntity, entities);
    return saved.map((e) => CreditCardMapper.statementToDomain(e));
  }

  async deleteStatement(id: string): Promise<void> {
    await this.txManager.getManager().delete(CreditCardStatementEntity, { id });
  }

  async findInstallmentPlan(
    planId: string,
    creditCardId: string,
  ): Promise<CreditCardInstallmentPlan | null> {
    const entity = await this.txManager.getManager().findOne(CreditCardInstallmentPlanEntity, {
      where: { id: planId, creditCardId },
      relations: ['installments'],
    });
    return entity ? CreditCardMapper.planToDomain(entity) : null;
  }

  async saveInstallmentPlan(
    plan: SaveCreditCardInstallmentPlanInput,
  ): Promise<CreditCardInstallmentPlan> {
    const manager = this.txManager.getManager();
    const created = manager.create(CreditCardInstallmentPlanEntity, {
      ...(plan.id ? { id: plan.id } : {}),
      creditCardId: plan.creditCardId,
      purchaseTransactionId: plan.purchaseTransactionId,
      description: plan.description,
      categoryAccountId: plan.categoryAccountId,
      interestExpenseAccountId: plan.interestExpenseAccountId,
      purchaseDate: plan.purchaseDate,
      totalCapital: plan.totalCapital,
      startInstallmentNumber: plan.startInstallmentNumber,
      installmentsCount: plan.installmentsCount,
      withInterest: plan.withInterest,
      isPreexisting: plan.isPreexisting,
      status: plan.status,
      terminatedAtDate: plan.terminatedAtDate,
      terminatedStatementPeriod: plan.terminatedStatementPeriod,
      acceleratedCapitalAmount: plan.acceleratedCapitalAmount,
      refundedBilledCapital: plan.refundedBilledCapital,
      decayFeeTransactionId: plan.decayFeeTransactionId,
      refundTransactionId: plan.refundTransactionId,
      terminationSnapshotJson: plan.terminationSnapshotJson,
    });
    const saved = await manager.save(CreditCardInstallmentPlanEntity, created);
    return CreditCardMapper.planToDomain(saved);
  }

  async saveInstallments(
    installments: SaveCreditCardInstallmentInput[],
  ): Promise<CreditCardInstallment[]> {
    if (installments.length === 0) return [];
    const manager = this.txManager.getManager();
    const entities = installments.map((inst) =>
      manager.create(CreditCardInstallmentEntity, {
        ...(inst.id ? { id: inst.id } : {}),
        planId: inst.planId,
        installmentNumber: inst.installmentNumber,
        targetStatementPeriod: inst.targetStatementPeriod,
        principalAmount: inst.principalAmount,
        interestAmount: inst.interestAmount,
        interestTransactionId: inst.interestTransactionId,
        absorbedByCatchup: inst.absorbedByCatchup,
        status: inst.status,
      }),
    );
    const saved = await manager.save(CreditCardInstallmentEntity, entities);
    return saved.map((e) => CreditCardMapper.installmentToDomain(e));
  }

  async deleteInstallmentsByPlan(planId: string): Promise<void> {
    await this.txManager.getManager().delete(CreditCardInstallmentEntity, { planId });
  }

  async deleteInstallmentsByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.txManager.getManager().delete(CreditCardInstallmentEntity, { id: In(ids) });
  }

  async deleteInstallmentPlan(planId: string): Promise<void> {
    await this.txManager.getManager().delete(CreditCardInstallmentPlanEntity, { id: planId });
  }

  async findCycleOverride(
    creditCardId: string,
    transactionId: string,
  ): Promise<CreditCardTransactionCycleOverride | null> {
    const entity = await this.txManager
      .getManager()
      .findOne(CreditCardTransactionCycleOverrideEntity, {
        where: { creditCardId, transactionId },
      });
    return entity ? CreditCardMapper.overrideToDomain(entity) : null;
  }

  async loadCycleOverridesForCard(creditCardId: string): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    const rows =
      (await this.txManager.getManager().find(CreditCardTransactionCycleOverrideEntity, {
        where: { creditCardId },
      })) || [];
    for (const row of rows) {
      result.set(row.transactionId, row.targetStatementPeriod);
    }
    return result;
  }

  async saveCycleOverride(
    override: SaveCreditCardCycleOverrideInput,
  ): Promise<CreditCardTransactionCycleOverride> {
    const manager = this.txManager.getManager();
    const created = manager.create(CreditCardTransactionCycleOverrideEntity, {
      ...(override.id ? { id: override.id } : {}),
      creditCardId: override.creditCardId,
      transactionId: override.transactionId,
      targetStatementPeriod: override.targetStatementPeriod,
    });
    const saved = await manager.save(CreditCardTransactionCycleOverrideEntity, created);
    return CreditCardMapper.overrideToDomain(saved);
  }

  async deleteCycleOverride(id: string): Promise<void> {
    await this.txManager.getManager().delete(CreditCardTransactionCycleOverrideEntity, { id });
  }

  async findPaymentPlanItems(creditCardId: string): Promise<CreditCardPaymentPlanItem[]> {
    const rows =
      (await this.txManager.getManager().find(CreditCardPaymentPlanEntity, {
        where: { creditCardId },
      })) || [];
    return rows.map((r) => CreditCardMapper.paymentPlanItemToDomain(r));
  }

  async savePaymentPlanItem(
    item: SaveCreditCardPaymentPlanItemInput,
  ): Promise<CreditCardPaymentPlanItem> {
    const manager = this.txManager.getManager();
    const created = manager.create(CreditCardPaymentPlanEntity, {
      ...(item.id ? { id: item.id } : {}),
      creditCardId: item.creditCardId,
      duePeriod: item.duePeriod,
      plannedUsage: item.plannedUsage,
      plannedPayment: item.plannedPayment,
    });
    const saved = await manager.save(CreditCardPaymentPlanEntity, created);
    return CreditCardMapper.paymentPlanItemToDomain(saved);
  }

  async deletePaymentPlanItem(id: string): Promise<void> {
    await this.txManager.getManager().delete(CreditCardPaymentPlanEntity, { id });
  }

  async deletePaymentPlanByCard(creditCardId: string): Promise<void> {
    await this.txManager.getManager().delete(CreditCardPaymentPlanEntity, { creditCardId });
  }

  async loadCardTransactions(
    userId: string,
    liabilityAccountId: string,
  ): Promise<CardLedgerTransactionInput[]> {
    const manager = this.txManager.getManager();
    const rawRows = await manager
      .createQueryBuilder(JournalEntryEntity, 'je')
      .select('DISTINCT je.transactionId', 'transactionId')
      .innerJoin('je.transaction', 'tx', 'tx.userId = :userId', { userId })
      .where('je.accountId = :liabilityAccountId', { liabilityAccountId })
      .getRawMany<{ transactionId: string }>();

    const txIds = rawRows.map((r) => r.transactionId).filter(Boolean);
    if (txIds.length === 0) {
      return [];
    }

    const entities =
      (await manager.find(TransactionEntity, {
        where: { id: In(txIds), userId },
        relations: ['entries', 'entries.account'],
        order: { accountingDate: 'ASC', createdAt: 'ASC' },
      })) || [];

    return entities.map((tx) => CreditCardMapper.transactionToInput(tx));
  }

  async findTransactionById(
    txId: string,
    userId: string,
  ): Promise<CardLedgerTransactionInput | null> {
    const entity = await this.txManager.getManager().findOne(TransactionEntity, {
      where: { id: txId, userId },
      relations: ['entries'],
    });
    return entity ? CreditCardMapper.transactionToInput(entity) : null;
  }

  async deleteCardGraph(
    userId: string,
    cardId: string,
    liabilityAccountId: string,
    deleteTransactions?: () => Promise<void>,
  ): Promise<void> {
    const manager = this.txManager.getManager();
    const plans = await manager.find(CreditCardInstallmentPlanEntity, {
      where: { creditCardId: cardId },
    });
    const planIds = plans.map((p) => p.id);

    if (planIds.length > 0) {
      await manager
        .createQueryBuilder()
        .delete()
        .from(CreditCardInstallmentEntity)
        .where('plan_id IN (:...planIds)', { planIds })
        .execute();
      await manager.delete(CreditCardInstallmentPlanEntity, { creditCardId: cardId });
    }

    await manager.delete(CreditCardPaymentPlanEntity, { creditCardId: cardId });
    await manager.delete(CreditCardTransactionCycleOverrideEntity, { creditCardId: cardId });
    await manager.delete(CreditCardStatementEntity, { creditCardId: cardId });
    await manager.delete(CreditCardEntity, { id: cardId, userId });

    if (deleteTransactions) {
      await deleteTransactions();
    }

    await manager.query(`DELETE FROM "account_period_balances" WHERE "account_id" = $1`, [
      liabilityAccountId,
    ]);
    await manager.query(`DELETE FROM "budget_items" WHERE "account_id" = $1`, [liabilityAccountId]);
    await manager.delete(AccountEntity, { id: liabilityAccountId, userId });
  }
}
