import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountsModule } from '../../accounts/infrastructure/accounts.module';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { LedgerModule } from '../../ledger/infrastructure/ledger.module';
import { CreateLoanUseCase } from '../application/use-cases/create-loan.use-case';
import { DeleteLoanPaymentUseCase } from '../application/use-cases/delete-loan-payment.use-case';
import { DeleteLoanUseCase } from '../application/use-cases/delete-loan.use-case';
import { GetLoansUseCase } from '../application/use-cases/get-loans.use-case';
import { LoanCashFlowAdapter } from '../application/adapters/loan-cash-flow.adapter';
import { PayLoanInstallmentUseCase } from '../application/use-cases/pay-loan-installment.use-case';
import { UpdateLoanPlanUseCase } from '../application/use-cases/update-loan-plan.use-case';
import { LoanRepository } from '../domain/repositories/loan.repository';
import { LoanController } from './http/loan.controller';
import { LoanChargeColumnEntity } from './persistence/entities/loan-charge-column.entity';
import { LoanInstallmentEntity } from './persistence/entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from './persistence/entities/loan-payment-allocation.entity';
import { LoanEntity } from './persistence/entities/loan.entity';
import { TypeOrmLoanRepository } from './persistence/repositories/typeorm-loan.repository';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      LoanEntity,
      LoanChargeColumnEntity,
      LoanInstallmentEntity,
      LoanPaymentAllocationEntity,
    ]),
    AuthModule,
    CurrenciesModule,
    AccountsModule,
    LedgerModule,
  ],
  controllers: [LoanController],
  providers: [
    GetLoansUseCase,
    CreateLoanUseCase,
    PayLoanInstallmentUseCase,
    DeleteLoanPaymentUseCase,
    UpdateLoanPlanUseCase,
    DeleteLoanUseCase,
    LoanCashFlowAdapter,
    TypeOrmLoanRepository,
    {
      provide: LoanRepository,
      useExisting: TypeOrmLoanRepository,
    },
  ],
  exports: [
    GetLoansUseCase,
    CreateLoanUseCase,
    PayLoanInstallmentUseCase,
    DeleteLoanPaymentUseCase,
    UpdateLoanPlanUseCase,
    DeleteLoanUseCase,
    LoanCashFlowAdapter,
    LoanRepository,
  ],
})
export class LoansModule {}
