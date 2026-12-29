import { Module } from '@nestjs/common';
import { AccountsModule } from '../../accounts/infrastructure/accounts.module';
import { AuthModule } from '../../auth/infrastructure/auth.module';
import { CreditCardsModule } from '../../credit-cards/infrastructure/credit-cards.module';
import { CurrenciesModule } from '../../currencies/infrastructure/currencies.module';
import { LedgerModule } from '../../ledger/infrastructure/ledger.module';
import { PeriodsModule } from '../../periods/infrastructure/periods.module';
import { CompleteOnboardingUseCase } from '../application/use-cases/complete-onboarding.use-case';
import { OnboardingLedgerPort } from '../application/ports/onboarding-ledger.port';
import { OnboardingController } from './http/onboarding.controller';
import { TypeOrmOnboardingLedgerAdapter } from './persistence/adapters/typeorm-onboarding-ledger.adapter';

@Module({
  imports: [
    AuthModule,
    CurrenciesModule,
    PeriodsModule,
    AccountsModule,
    LedgerModule,
    CreditCardsModule,
  ],
  controllers: [OnboardingController],
  providers: [
    CompleteOnboardingUseCase,
    TypeOrmOnboardingLedgerAdapter,
    {
      provide: OnboardingLedgerPort,
      useExisting: TypeOrmOnboardingLedgerAdapter,
    },
  ],
})
export class OnboardingModule {}
