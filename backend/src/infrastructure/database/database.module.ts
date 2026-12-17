import { Module, OnApplicationBootstrap, Logger } from '@nestjs/common';
import { TypeOrmModule, InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { join } from 'path';
import { CURRENCY_CATALOG_DEFAULTS } from '@sistema-contable/shared';
import { CurrencyEntity } from './entities/currency.entity';
import { UserCurrencyRateEntity } from './entities/user-currency-rate.entity';
import { RefreshTokenEntity } from './entities/refresh-token.entity';
import { PeriodEntity } from './entities/period.entity';
import { AccountPeriodBalanceEntity } from './entities/account-period-balance.entity';

import { UserEntity } from './entities/user.entity';
import { PasswordResetTokenEntity } from './entities/password-reset-token.entity';
import { BudgetReassignmentEntity } from './entities/budget-reassignment.entity';
import { BudgetEntity } from './entities/budget.entity';
import { BudgetItemEntity } from './entities/budget-item.entity';
import { ContactEntity } from './entities/contact.entity';
import { CommitmentEntity } from './entities/commitment.entity';
import { CommitmentInstallmentEntity } from './entities/commitment-installment.entity';
import { CommitmentSettlementEntity } from './entities/commitment-settlement.entity';
import { LoanEntity } from './entities/loan.entity';
import { LoanChargeColumnEntity } from './entities/loan-charge-column.entity';
import { LoanInstallmentEntity } from './entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from './entities/loan-payment-allocation.entity';
import { CreditCardEntity } from './entities/credit-card.entity';
import { CreditCardStatementEntity } from './entities/credit-card-statement.entity';
import { CreditCardInstallmentPlanEntity } from './entities/credit-card-installment-plan.entity';
import { CreditCardInstallmentEntity } from './entities/credit-card-installment.entity';
import { CreditCardTransactionCycleOverrideEntity } from './entities/credit-card-transaction-cycle-override.entity';
import { CreditCardPaymentPlanEntity } from './entities/credit-card-payment-plan.entity';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => {
        const isProd = process.env.NODE_ENV === 'production';
        const isSsl =
          process.env.DATABASE_SSL === 'true' ||
          (process.env.DATABASE_URL && process.env.DATABASE_URL.includes('sslmode=require'));

        const hostInfo = process.env.DATABASE_URL
          ? process.env.DATABASE_URL.replace(/:[^:@]+@/, ':***@')
          : `${process.env.DATABASE_HOST || 'localhost'}:${process.env.DATABASE_PORT || '5432'}/${process.env.DATABASE_NAME || 'sistema_contable'}`;

        Logger.log(
          `Initializing database connection to: ${hostInfo} (SSL: ${Boolean(isSsl)}, Env: ${process.env.NODE_ENV || 'development'})`,
          'DatabaseModule',
        );

        return {
          type: 'postgres',
          ...(process.env.DATABASE_URL
            ? { url: process.env.DATABASE_URL }
            : {
                host: process.env.DATABASE_HOST || 'localhost',
                port: parseInt(process.env.DATABASE_PORT || '5432', 10),
                username: process.env.DATABASE_USER || 'postgres',
                password: process.env.DATABASE_PASSWORD || 'postgres_password',
                database: process.env.DATABASE_NAME || 'sistema_contable',
              }),
          ssl: isSsl ? { rejectUnauthorized: false } : false,
          connectTimeoutMS: 10000,
          autoLoadEntities: true,
          migrations: [join(__dirname, 'migrations', '*.{js,ts}')],
          synchronize: !isProd,
          migrationsRun: isProd,
          logging: isProd ? ['error'] : ['query', 'error'],
        };
      },
    }),
    TypeOrmModule.forFeature([
      UserEntity,
      CurrencyEntity,
      UserCurrencyRateEntity,
      RefreshTokenEntity,
      PasswordResetTokenEntity,
      PeriodEntity,
      AccountPeriodBalanceEntity,
      BudgetEntity,
      BudgetItemEntity,
      BudgetReassignmentEntity,
      ContactEntity,
      CommitmentEntity,
      CommitmentInstallmentEntity,
      CommitmentSettlementEntity,
      LoanEntity,
      LoanChargeColumnEntity,
      LoanInstallmentEntity,
      LoanPaymentAllocationEntity,
      CreditCardEntity,
      CreditCardStatementEntity,
      CreditCardInstallmentPlanEntity,
      CreditCardInstallmentEntity,
      CreditCardTransactionCycleOverrideEntity,
      CreditCardPaymentPlanEntity,
    ]),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule implements OnApplicationBootstrap {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async onApplicationBootstrap() {
    const currencyRepo = this.dataSource.getRepository(CurrencyEntity);
    const usdDefault = CURRENCY_CATALOG_DEFAULTS.find((c) => c.code === 'USD');
    const pygDefault = CURRENCY_CATALOG_DEFAULTS.find((c) => c.code === 'PYG');
    const pygPerUsd = pygDefault?.defaultRateToUsd ?? 7500;

    for (const def of CURRENCY_CATALOG_DEFAULTS) {
      const legacyRateToBase = def.isGlobalDefault
        ? 1.0
        : def.code === usdDefault?.code
          ? pygPerUsd
          : Number((pygPerUsd / def.defaultRateToUsd).toFixed(4));

      const existing = await currencyRepo.findOne({ where: { code: def.code } });
      if (!existing) {
        await currencyRepo.save(
          currencyRepo.create({
            code: def.code,
            name: def.name,
            symbol: def.symbol,
            rateToBase: legacyRateToBase,
            defaultRateToUsd: def.defaultRateToUsd,
            isBase: def.isGlobalDefault,
            decimalPlaces: def.decimalPlaces,
          }),
        );
      } else {
        let dirty = false;
        if (Number(existing.defaultRateToUsd) !== def.defaultRateToUsd) {
          existing.defaultRateToUsd = def.defaultRateToUsd;
          dirty = true;
        }
        if (existing.decimalPlaces !== def.decimalPlaces) {
          existing.decimalPlaces = def.decimalPlaces;
          dirty = true;
        }
        if (existing.symbol !== def.symbol) {
          existing.symbol = def.symbol;
          dirty = true;
        }
        if (existing.name !== def.name) {
          existing.name = def.name;
          dirty = true;
        }
        if (dirty) {
          await currencyRepo.save(existing);
        }
      }
    }
  }
}
