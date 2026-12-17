import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from '../database/entities/user.entity';
import { CurrencyEntity } from '../database/entities/currency.entity';
import { AccountEntity } from '../database/entities/account.entity';
import { TransactionEntity } from '../database/entities/transaction.entity';
import { JournalEntryEntity } from '../database/entities/journal-entry.entity';
import { PeriodEntity } from '../database/entities/period.entity';
import { BudgetEntity } from '../database/entities/budget.entity';
import { AuthModule } from '../auth/auth.module';
import { CurrenciesModule } from '../currencies/currencies.module';
import { LedgerModule } from '../ledger/ledger.module';
import { CreditCardsModule } from '../credit-cards/credit-cards.module';
import { OnboardingController } from '../controllers/onboarding.controller';
import { CompleteOnboardingUseCase } from '../../application/onboarding/complete-onboarding.use-case';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      UserEntity,
      CurrencyEntity,
      AccountEntity,
      TransactionEntity,
      JournalEntryEntity,
      PeriodEntity,
      BudgetEntity,
    ]),
    AuthModule,
    CurrenciesModule,
    LedgerModule,
    CreditCardsModule,
  ],
  controllers: [OnboardingController],
  providers: [CompleteOnboardingUseCase],
  exports: [CompleteOnboardingUseCase],
})
export class OnboardingModule {}
