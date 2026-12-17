import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CurrenciesModule } from '../currencies/currencies.module';
import { LedgerModule } from '../ledger/ledger.module';
import { CreditCardsModule } from '../credit-cards/credit-cards.module';
import { OnboardingController } from '../controllers/onboarding.controller';
import { CompleteOnboardingUseCase } from '../../application/onboarding/complete-onboarding.use-case';

@Module({
  imports: [AuthModule, CurrenciesModule, LedgerModule, CreditCardsModule],
  controllers: [OnboardingController],
  providers: [CompleteOnboardingUseCase],
})
export class OnboardingModule {}
