import {
  CardLedgerTransactionInput,
  CreditCard,
  CreditCardInstallment,
  CreditCardInstallmentPlan,
  CreditCardPaymentPlanItem,
  CreditCardStatement,
  CreditCardStatus,
  CreditCardTransactionCycleOverride,
} from '../models/credit-card.model';

export type NewCreditCardInput = Omit<
  CreditCard,
  | 'id'
  | 'createdAt'
  | 'updatedAt'
  | 'currency'
  | 'liabilityAccount'
  | 'statements'
  | 'installmentPlans'
> & { id?: string };

export type SaveCreditCardStatementInput = Omit<CreditCardStatement, 'id'> & { id?: string };

export type SaveCreditCardInstallmentPlanInput = Omit<
  CreditCardInstallmentPlan,
  'id' | 'createdAt' | 'installments' | 'categoryAccountName' | 'interestExpenseAccountName'
> & { id?: string };

export type SaveCreditCardInstallmentInput = Omit<CreditCardInstallment, 'id'> & { id?: string };

export type SaveCreditCardCycleOverrideInput = Omit<
  CreditCardTransactionCycleOverride,
  'id' | 'createdAt'
> & { id?: string };

export type SaveCreditCardPaymentPlanItemInput = Omit<
  CreditCardPaymentPlanItem,
  'id' | 'updatedAt'
> & { id?: string };

export abstract class CreditCardRepository {
  abstract findById(id: string, userId: string): Promise<CreditCard | null>;
  abstract findByUser(userId: string, status?: CreditCardStatus): Promise<CreditCard[]>;
  abstract saveCard(card: NewCreditCardInput): Promise<CreditCard>;
  abstract updateTransactionOrigin(txId: string, originEntityId: string): Promise<void>;

  abstract findStatement(
    creditCardId: string,
    statementPeriod: string,
  ): Promise<CreditCardStatement | null>;
  abstract findStatementsByPeriods(
    creditCardId: string,
    periods: string[],
  ): Promise<CreditCardStatement[]>;
  abstract findStatementsByCard(creditCardId: string): Promise<CreditCardStatement[]>;
  abstract saveStatement(statement: SaveCreditCardStatementInput): Promise<CreditCardStatement>;
  abstract saveStatements(
    statements: SaveCreditCardStatementInput[],
  ): Promise<CreditCardStatement[]>;
  abstract deleteStatement(id: string): Promise<void>;

  abstract findInstallmentPlan(
    planId: string,
    creditCardId: string,
  ): Promise<CreditCardInstallmentPlan | null>;
  abstract saveInstallmentPlan(
    plan: SaveCreditCardInstallmentPlanInput,
  ): Promise<CreditCardInstallmentPlan>;
  abstract saveInstallments(
    installments: SaveCreditCardInstallmentInput[],
  ): Promise<CreditCardInstallment[]>;
  abstract deleteInstallmentsByPlan(planId: string): Promise<void>;
  abstract deleteInstallmentsByIds(ids: string[]): Promise<void>;
  abstract deleteInstallmentPlan(planId: string): Promise<void>;

  abstract findCycleOverride(
    creditCardId: string,
    transactionId: string,
  ): Promise<CreditCardTransactionCycleOverride | null>;
  abstract loadCycleOverridesForCard(creditCardId: string): Promise<Map<string, string>>;
  abstract saveCycleOverride(
    override: SaveCreditCardCycleOverrideInput,
  ): Promise<CreditCardTransactionCycleOverride>;
  abstract deleteCycleOverride(id: string): Promise<void>;

  abstract findPaymentPlanItems(creditCardId: string): Promise<CreditCardPaymentPlanItem[]>;
  abstract savePaymentPlanItem(
    item: SaveCreditCardPaymentPlanItemInput,
  ): Promise<CreditCardPaymentPlanItem>;
  abstract deletePaymentPlanItem(id: string): Promise<void>;
  abstract deletePaymentPlanByCard(creditCardId: string): Promise<void>;

  abstract loadCardTransactions(
    userId: string,
    liabilityAccountId: string,
  ): Promise<CardLedgerTransactionInput[]>;
  abstract findTransactionById(
    txId: string,
    userId: string,
  ): Promise<CardLedgerTransactionInput | null>;

  abstract deleteCardGraph(
    userId: string,
    cardId: string,
    liabilityAccountId: string,
    deleteTransactions?: () => Promise<void>,
  ): Promise<void>;
}
