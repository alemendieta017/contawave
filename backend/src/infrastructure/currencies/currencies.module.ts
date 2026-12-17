import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CurrencyEntity } from '../database/entities/currency.entity';
import { UserCurrencyRateEntity } from '../database/entities/user-currency-rate.entity';
import { UserEntity } from '../database/entities/user.entity';
import { UserCurrencyService } from '../../application/currencies/user-currency.service';

@Module({
  imports: [TypeOrmModule.forFeature([CurrencyEntity, UserCurrencyRateEntity, UserEntity])],
  providers: [UserCurrencyService],
  exports: [UserCurrencyService],
})
export class CurrenciesModule {}
