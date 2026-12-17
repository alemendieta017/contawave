import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountEntity } from '../database/entities/account.entity';
import { AccountPeriodBalanceEntity } from '../database/entities/account-period-balance.entity';
import { BudgetItemEntity } from '../database/entities/budget-item.entity';
import { CreditCardEntity } from '../database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../database/entities/credit-card-installment.entity';
import { CreditCardInstallmentPlanEntity } from '../database/entities/credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from '../database/entities/credit-card-statement.entity';
import { CreditCardTransactionCycleOverrideEntity } from '../database/entities/credit-card-transaction-cycle-override.entity';
import { CreditCardPaymentPlanEntity } from '../database/entities/credit-card-payment-plan.entity';
import { CurrencyEntity } from '../database/entities/currency.entity';
import { JournalEntryEntity } from '../database/entities/journal-entry.entity';
import { TransactionEntity } from '../database/entities/transaction.entity';
import { AuthModule } from '../auth/auth.module';
import { CurrenciesModule } from '../currencies/currencies.module';
import { CommitmentsModule } from '../commitments/commitments.module';
import { CreditCardController } from '../controllers/credit-card.controller';
import { GetCreditCardsUseCase } from '../../application/credit-cards/get-credit-cards.use-case';
import { CreateCreditCardUseCase } from '../../application/credit-cards/create-credit-card.use-case';
import { UpdateCreditCardUseCase } from '../../application/credit-cards/update-credit-card.use-case';
import { ToggleArchiveCreditCardUseCase } from '../../application/credit-cards/toggle-archive-credit-card.use-case';
import { DeleteCreditCardUseCase } from '../../application/credit-cards/delete-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '../../application/credit-cards/create-installment-plan.use-case';
import { DeleteInstallmentPlanUseCase } from '../../application/credit-cards/delete-installment-plan.use-case';
import { RecordCreditCardPaymentUseCase } from '../../application/credit-cards/record-credit-card-payment.use-case';
import { RecordCreditCardRefundUseCase } from '../../application/credit-cards/record-credit-card-refund.use-case';
import { SetTransactionCycleOverrideUseCase } from '../../application/credit-cards/set-transaction-cycle-override.use-case';
import { CloseOrAdjustStatementUseCase } from '../../application/credit-cards/close-or-adjust-statement.use-case';
import { DecayInstallmentPlanUseCase } from '../../application/credit-cards/decay-installment-plan.use-case';
import { RefundInstallmentPlanUseCase } from '../../application/credit-cards/refund-installment-plan.use-case';
import { UndoInstallmentPlanTerminationUseCase } from '../../application/credit-cards/undo-installment-plan-termination.use-case';
import { GetCreditCardPaymentPlanUseCase } from '../../application/credit-cards/get-credit-card-payment-plan.use-case';
import { UpsertCreditCardPaymentPlanUseCase } from '../../application/credit-cards/upsert-credit-card-payment-plan.use-case';
import { CreditCardCashFlowAdapter } from '../../application/credit-cards/credit-card-cash-flow.adapter';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CreditCardEntity,
      CreditCardStatementEntity,
      CreditCardInstallmentPlanEntity,
      CreditCardInstallmentEntity,
      CreditCardTransactionCycleOverrideEntity,
      CreditCardPaymentPlanEntity,
      AccountEntity,
      CurrencyEntity,
      TransactionEntity,
      JournalEntryEntity,
      AccountPeriodBalanceEntity,
      BudgetItemEntity,
    ]),
    AuthModule,
    CurrenciesModule,
    CommitmentsModule,
  ],
  controllers: [CreditCardController],
  providers: [
    GetCreditCardsUseCase,
    CreateCreditCardUseCase,
    UpdateCreditCardUseCase,
    ToggleArchiveCreditCardUseCase,
    DeleteCreditCardUseCase,
    CreateInstallmentPlanUseCase,
    DeleteInstallmentPlanUseCase,
    RecordCreditCardPaymentUseCase,
    RecordCreditCardRefundUseCase,
    SetTransactionCycleOverrideUseCase,
    CloseOrAdjustStatementUseCase,
    DecayInstallmentPlanUseCase,
    RefundInstallmentPlanUseCase,
    UndoInstallmentPlanTerminationUseCase,
    GetCreditCardPaymentPlanUseCase,
    UpsertCreditCardPaymentPlanUseCase,
    CreditCardCashFlowAdapter,
  ],
  exports: [
    GetCreditCardsUseCase,
    CreateCreditCardUseCase,
    UpdateCreditCardUseCase,
    ToggleArchiveCreditCardUseCase,
    DeleteCreditCardUseCase,
    CreateInstallmentPlanUseCase,
    DeleteInstallmentPlanUseCase,
    RecordCreditCardPaymentUseCase,
    RecordCreditCardRefundUseCase,
    SetTransactionCycleOverrideUseCase,
    CloseOrAdjustStatementUseCase,
    DecayInstallmentPlanUseCase,
    RefundInstallmentPlanUseCase,
    UndoInstallmentPlanTerminationUseCase,
    GetCreditCardPaymentPlanUseCase,
    UpsertCreditCardPaymentPlanUseCase,
    CreditCardCashFlowAdapter,
  ],
})
export class CreditCardsModule {}
