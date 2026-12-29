import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountsModule } from '../../accounts/infrastructure/accounts.module';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { LedgerModule } from '../../ledger/infrastructure/ledger.module';
import { PeriodsModule } from '../../periods/infrastructure/periods.module';
import { CloseOrAdjustStatementUseCase } from '../application/use-cases/close-or-adjust-statement.use-case';
import { CreateCreditCardUseCase } from '../application/use-cases/create-credit-card.use-case';
import { CreateInstallmentPlanUseCase } from '../application/use-cases/create-installment-plan.use-case';
import { CreditCardReadService } from '../application/services/credit-card-read.service';
import { CreditCardCashFlowAdapter } from '../application/adapters/credit-card-cash-flow.adapter';
import { DecayInstallmentPlanUseCase } from '../application/use-cases/decay-installment-plan.use-case';
import { DeleteCreditCardUseCase } from '../application/use-cases/delete-credit-card.use-case';
import { DeleteInstallmentPlanUseCase } from '../application/use-cases/delete-installment-plan.use-case';
import { GetCreditCardPaymentPlanUseCase } from '../application/use-cases/get-credit-card-payment-plan.use-case';
import { GetCreditCardsUseCase } from '../application/use-cases/get-credit-cards.use-case';
import { CreditCardBudgetQueryPort } from '../application/ports/credit-card-budget-query.port';
import { RecordCreditCardPaymentUseCase } from '../application/use-cases/record-credit-card-payment.use-case';
import { RecordCreditCardRefundUseCase } from '../application/use-cases/record-credit-card-refund.use-case';
import { RefundInstallmentPlanUseCase } from '../application/use-cases/refund-installment-plan.use-case';
import { SetTransactionCycleOverrideUseCase } from '../application/use-cases/set-transaction-cycle-override.use-case';
import { ToggleArchiveCreditCardUseCase } from '../application/use-cases/toggle-archive-credit-card.use-case';
import { UndoInstallmentPlanTerminationUseCase } from '../application/use-cases/undo-installment-plan-termination.use-case';
import { UpdateCreditCardUseCase } from '../application/use-cases/update-credit-card.use-case';
import { UpdateInstallmentPlanUseCase } from '../application/use-cases/update-installment-plan.use-case';
import { UpsertCreditCardPaymentPlanUseCase } from '../application/use-cases/upsert-credit-card-payment-plan.use-case';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { CreditCardController } from './http/credit-card.controller';
import { CreditCardInstallmentPlanEntity } from './persistence/entities/credit-card-installment-plan.entity';
import { CreditCardInstallmentEntity } from './persistence/entities/credit-card-installment.entity';
import { CreditCardPaymentPlanEntity } from './persistence/entities/credit-card-payment-plan.entity';
import { CreditCardStatementEntity } from './persistence/entities/credit-card-statement.entity';
import { CreditCardTransactionCycleOverrideEntity } from './persistence/entities/credit-card-transaction-cycle-override.entity';
import { CreditCardEntity } from './persistence/entities/credit-card.entity';
import { TypeOrmCreditCardBudgetQuery } from './persistence/queries/typeorm-credit-card-budget.query';
import { TypeOrmCreditCardRepository } from './persistence/repositories/typeorm-credit-card.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      CreditCardEntity,
      CreditCardStatementEntity,
      CreditCardInstallmentPlanEntity,
      CreditCardInstallmentEntity,
      CreditCardTransactionCycleOverrideEntity,
      CreditCardPaymentPlanEntity,
    ]),
    AuthModule,
    CurrenciesModule,
    AccountsModule,
    LedgerModule,
    PeriodsModule,
  ],
  controllers: [CreditCardController],
  providers: [
    CreditCardReadService,
    GetCreditCardsUseCase,
    CreateCreditCardUseCase,
    UpdateCreditCardUseCase,
    ToggleArchiveCreditCardUseCase,
    DeleteCreditCardUseCase,
    CreateInstallmentPlanUseCase,
    UpdateInstallmentPlanUseCase,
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
    TypeOrmCreditCardRepository,
    {
      provide: CreditCardRepository,
      useExisting: TypeOrmCreditCardRepository,
    },
    TypeOrmCreditCardBudgetQuery,
    {
      provide: CreditCardBudgetQueryPort,
      useExisting: TypeOrmCreditCardBudgetQuery,
    },
  ],
  exports: [
    CreditCardReadService,
    GetCreditCardsUseCase,
    CreateCreditCardUseCase,
    UpdateCreditCardUseCase,
    ToggleArchiveCreditCardUseCase,
    DeleteCreditCardUseCase,
    CreateInstallmentPlanUseCase,
    UpdateInstallmentPlanUseCase,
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
    CreditCardRepository,
  ],
})
export class CreditCardsModule {}
