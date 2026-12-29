import { NestFactory } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { AppModule } from '../../../../app.module';
import { BalanceUpdateService } from '../../../../periods/application/services/balance-update.service';
import { TypeOrmTransactionManager } from '../typeorm-transaction-manager';
import { baseScenario } from './scenarios/base.scenario';
import { defaultScenario } from './scenarios/default.scenario';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const dataSource = app.get(DataSource);
  const txManager = app.get(TypeOrmTransactionManager);
  const balanceUpdateService = app.get(BalanceUpdateService);

  const args = process.argv.slice(2);
  const scenarioArg = args.find((arg) => arg.startsWith('--scenario='));
  const scenario = scenarioArg ? scenarioArg.split('=')[1] : 'default';

  if (scenario !== 'base' && scenario !== 'default') {
    console.error(
      `[SEEDER] Escenario desconocido: "${scenario}". Opciones válidas: "default", "base".`,
    );
    await app.close();
    process.exit(1);
  }

  console.log(`[SEEDER] Iniciando sembrado para el escenario: "${scenario}"...`);

  // Limpieza inicial de la base de datos para garantizar idempotencia
  await dataSource.query(
    'TRUNCATE TABLE refresh_tokens, user_currency_rates, credit_card_payment_plans, credit_card_transaction_cycle_overrides, credit_card_installments, credit_card_installment_plans, credit_card_statements, credit_cards, loan_payment_allocations, loan_installments, loan_charge_columns, loans, commitment_settlements, commitment_installments, commitments, contacts, journal_entries, transactions, account_period_balances, budget_items, budgets, periods, accounts, currencies, users RESTART IDENTITY CASCADE',
  );
  console.log('[SEEDER] Tablas limpiadas exitosamente.');

  // Ejecutamos los escenarios dentro de TypeOrmTransactionManager para que todos los repositorios
  // y servicios de dominio compartan el mismo EntityManager activo vía AsyncLocalStorage.
  await txManager.runInTransaction(async () => {
    if (scenario === 'base') {
      await baseScenario(txManager);
    } else {
      await defaultScenario(txManager, balanceUpdateService);
    }
  });

  console.log('[SEEDER] Sembrado finalizado con éxito.');
  await app.close();
}

bootstrap().catch((err) => {
  console.error('[SEEDER] Error crítico durante el sembrado:', err);
  process.exit(1);
});
