import { AccountStatus, DEFAULT_STARTER_ACCOUNTS } from '@sistema-contable/shared';
import { DataSource, EntityManager } from 'typeorm';
import { TypeOrmUserRepository } from '@/auth/infrastructure/persistence/repositories/typeorm-user.repository';
import { TypeOrmTransactionManager } from '@/shared/infrastructure/database/typeorm-transaction-manager';

describe('TypeOrmUserRepository.provisionStarterAccounts', () => {
  const userId = '11111111-1111-4111-8111-111111111111';
  const baseCurrencyId = '22222222-2222-4222-8222-222222222222';

  it('inserts all DEFAULT_STARTER_ACCOUNTS with parameterized SQL and exact bound params (no DEFAULT for user_id)', async () => {
    const queryMock = jest.fn().mockResolvedValue(undefined);
    const rootManager = { query: queryMock } as unknown as EntityManager;
    const dataSource = {
      manager: rootManager,
      transaction: jest.fn(),
    } as unknown as DataSource;

    const txManager = new TypeOrmTransactionManager(dataSource);
    const repository = new TypeOrmUserRepository(txManager);

    await repository.provisionStarterAccounts(userId, baseCurrencyId);

    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];

    expect(sql).toContain('INSERT INTO "accounts"');
    for (const column of [
      'user_id',
      'name',
      'type',
      'currency_id',
      'status',
      'is_cash_or_bank',
      'system_role',
      'is_control_account',
      'control_type',
      'metadata',
      'parent_id',
    ]) {
      expect(sql).toContain(`"${column}"`);
    }
    expect(sql).not.toMatch(/\bDEFAULT\b/i);

    expect(params).toHaveLength(DEFAULT_STARTER_ACCOUNTS.length * 11);

    DEFAULT_STARTER_ACCOUNTS.forEach((item, index) => {
      const offset = index * 11;
      expect(sql).toContain(
        `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, $${offset + 5}, $${offset + 6}, $${offset + 7}, $${offset + 8}, $${offset + 9}, $${offset + 10}, $${offset + 11})`,
      );
      expect(params.slice(offset, offset + 11)).toEqual([
        userId,
        item.name,
        item.type,
        baseCurrencyId,
        AccountStatus.ACTIVE,
        Boolean(item.isCashOrBank),
        item.systemRole || null,
        Boolean(item.isControlAccount),
        item.controlType || null,
        null,
        null,
      ]);
    });
  });

  it('uses the active transaction EntityManager when invoked inside TypeOrmTransactionManager.runInTransaction', async () => {
    const rootQuery = jest.fn().mockResolvedValue(undefined);
    const txQuery = jest.fn().mockResolvedValue(undefined);
    const rootManager = { query: rootQuery } as unknown as EntityManager;
    const txEntityManager = { query: txQuery } as unknown as EntityManager;

    const dataSource = {
      manager: rootManager,
      transaction: jest.fn(async (work: (em: EntityManager) => Promise<unknown>) =>
        work(txEntityManager),
      ),
    } as unknown as DataSource;

    const txManager = new TypeOrmTransactionManager(dataSource);
    const repository = new TypeOrmUserRepository(txManager);

    await txManager.runInTransaction(async () => {
      await repository.provisionStarterAccounts(userId, baseCurrencyId);
    });

    expect(rootQuery).not.toHaveBeenCalled();
    expect(txQuery).toHaveBeenCalledTimes(1);
    const [, params] = txQuery.mock.calls[0] as [string, unknown[]];
    expect(params).toHaveLength(DEFAULT_STARTER_ACCOUNTS.length * 11);
  });

  it('skips querying when DEFAULT_STARTER_ACCOUNTS is empty', async () => {
    await jest.isolateModulesAsync(async () => {
      jest.doMock('@sistema-contable/shared', () => {
        const actual = jest.requireActual('@sistema-contable/shared');
        return {
          ...actual,
          DEFAULT_STARTER_ACCOUNTS: [],
        };
      });

      const { TypeOrmUserRepository: IsolatedRepo } =
        await import('@/auth/infrastructure/persistence/repositories/typeorm-user.repository');
      const { TypeOrmTransactionManager: IsolatedTxManager } =
        await import('@/shared/infrastructure/database/typeorm-transaction-manager');

      const queryMock = jest.fn();
      const dataSource = {
        manager: { query: queryMock } as unknown as EntityManager,
      } as unknown as DataSource;

      const repo = new IsolatedRepo(new IsolatedTxManager(dataSource));
      await repo.provisionStarterAccounts(userId, baseCurrencyId);

      expect(queryMock).not.toHaveBeenCalled();
    });
  });
});
