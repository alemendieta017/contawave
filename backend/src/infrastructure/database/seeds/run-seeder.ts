import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../../app.module';
import { DataSource } from 'typeorm';
import { baseScenario } from './scenarios/base.scenario';
import { defaultScenario } from './scenarios/default.scenario';
import { BalanceUpdateService } from '../../../application/periods/balance-update.service';

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(AppModule);
  const dataSource = app.get(DataSource);
  const balanceUpdateService = app.get(BalanceUpdateService);

  const args = process.argv.slice(2);
  const scenarioArg = args.find((arg) => arg.startsWith('--scenario='));
  const scenario = scenarioArg ? scenarioArg.split('=')[1] : 'default';

  console.log(`[SEEDER] Iniciando sembrado para el escenario: "${scenario}"...`);

  // Limpieza inicial de la base de datos para garantizar idempotencia
  await dataSource.query(
    'TRUNCATE TABLE refresh_tokens, user_currency_rates, credit_card_payment_plans, credit_card_transaction_cycle_overrides, credit_card_installments, credit_card_installment_plans, credit_card_statements, credit_cards, loan_payment_allocations, loan_installments, loan_charge_columns, loans, commitment_settlements, commitment_installments, commitments, contacts, journal_entries, transactions, account_period_balances, budget_items, budgets, periods, accounts, currencies, users RESTART IDENTITY CASCADE',
  );
  console.log('[SEEDER] Tablas limpiadas exitosamente.');

  // Ejecutamos los escenarios directamente usando el EntityManager del DataSource
  // Esto permite que UseCases internos abran sus propias transacciones serializables
  // y puedan ver los datos insertados secuencialmente.
  const em = dataSource.manager;
  switch (scenario) {
    case 'base':
      await baseScenario(em);
      break;
    case 'default':
      await defaultScenario(em, balanceUpdateService);
      break;
    default:
      console.error(
        `[SEEDER] Escenario desconocido: "${scenario}". Opciones válidas: "default", "base".`,
      );
      process.exit(1);
  }

  console.log('[SEEDER] Sembrado finalizado con éxito.');
  await app.close();
}

bootstrap().catch((err) => {
  console.error('[SEEDER] Error crítico durante el sembrado:', err);
  process.exit(1);
});
