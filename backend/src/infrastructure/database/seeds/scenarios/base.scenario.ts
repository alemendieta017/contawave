import { EntityManager } from 'typeorm';
import { UserEntity } from '../../entities/user.entity';
import { CurrencyEntity } from '../../entities/currency.entity';
import { syncCurrencyCatalog } from '../../currency-catalog.helper';
import * as bcrypt from 'bcrypt';

export async function baseScenario(
  em: EntityManager,
): Promise<{ user: UserEntity; baseCurrency: CurrencyEntity }> {
  // 1. Sembrar catálogo completo de monedas por defecto desde CURRENCY_CATALOG_DEFAULTS
  const { globalDefault: baseCurrency } = await syncCurrencyCatalog(em);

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
