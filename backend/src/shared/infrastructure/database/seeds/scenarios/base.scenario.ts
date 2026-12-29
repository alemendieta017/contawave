import bcrypt from 'bcrypt';
import { UserEntity } from '../../../../../auth/infrastructure/persistence/entities/user.entity';
import { syncCurrencyCatalog } from '../../../../../currencies/application/helpers/currency-catalog.helper';
import { Currency } from '../../../../../currencies/domain/models/currency.model';
import { TypeOrmCurrencyRepository } from '../../../../../currencies/infrastructure/persistence/repositories/typeorm-currency.repository';
import { TypeOrmTransactionManager } from '../../typeorm-transaction-manager';

export async function baseScenario(
  txManager: TypeOrmTransactionManager,
): Promise<{ user: UserEntity; baseCurrency: Currency }> {
  const em = txManager.getManager();
  const currencyRepository = new TypeOrmCurrencyRepository(txManager);

  // 1. Sembrar catálogo completo de monedas por defecto desde CURRENCY_CATALOG_DEFAULTS
  const { globalDefault: baseCurrency } = await syncCurrencyCatalog(currencyRepository);

  // 2. Sembrar usuario de pruebas
  const email = 'test@sistema.com';
  let user = await em.findOne(UserEntity, { where: { email } });
  if (!user) {
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash('password123', salt);

    user = em.create(UserEntity, {
      email,
      passwordHash,
      isOnboarded: true,
      baseCurrencyId: baseCurrency.id,
    });
    user = await em.save(UserEntity, user);
    console.log(`[SEED] Usuario de pruebas creado: ${email} con contraseña "password123"`);
  }

  return { user, baseCurrency };
}
