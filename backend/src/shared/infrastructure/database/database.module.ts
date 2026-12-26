import { Global, Logger, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { join } from 'path';
import { TransactionManager } from '../../application/ports/transaction-manager.port';
import { TypeOrmTransactionManager } from './typeorm-transaction-manager';

@Global()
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
  ],
  providers: [
    TypeOrmTransactionManager,
    {
      provide: TransactionManager,
      useExisting: TypeOrmTransactionManager,
    },
  ],
  exports: [TypeOrmModule, TypeOrmTransactionManager, TransactionManager],
})
export class DatabaseModule {}
