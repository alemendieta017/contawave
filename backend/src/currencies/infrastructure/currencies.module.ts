import { Module, OnApplicationBootstrap } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { syncCurrencyCatalog } from '../application/helpers/currency-catalog.helper';
import { UserCurrencyService } from '../application/services/user-currency.service';
import { CurrencyRepository } from '../domain/repositories/currency.repository';
import { CurrencyController } from './http/currency.controller';
import { CurrencyEntity } from './persistence/entities/currency.entity';
import { UserCurrencyRateEntity } from './persistence/entities/user-currency-rate.entity';
import { TypeOrmCurrencyRepository } from './persistence/repositories/typeorm-currency.repository';

@Module({
  imports: [TypeOrmModule.forFeature([CurrencyEntity, UserCurrencyRateEntity])],
  controllers: [CurrencyController],
  providers: [
    TypeOrmCurrencyRepository,
    {
      provide: CurrencyRepository,
      useExisting: TypeOrmCurrencyRepository,
    },
    UserCurrencyService,
  ],
  exports: [UserCurrencyService, CurrencyRepository],
})
export class CurrenciesModule implements OnApplicationBootstrap {
  constructor(private readonly currencyRepository: CurrencyRepository) {}

  async onApplicationBootstrap(): Promise<void> {
    await syncCurrencyCatalog(this.currencyRepository);
  }
}
