import { DataSource, EntityManager } from 'typeorm';
import { TypeOrmTransactionManager } from '@/shared/infrastructure/database/typeorm-transaction-manager';

describe('TypeOrmTransactionManager', () => {
  let rootManager: EntityManager;
  let txManager1: EntityManager;
  let txManager2: EntityManager;
  let dataSourceMock: {
    manager: EntityManager;
    transaction: jest.Mock;
  };
  let manager: TypeOrmTransactionManager;

  beforeEach(() => {
    rootManager = { id: 'root-em' } as unknown as EntityManager;
    txManager1 = { id: 'tx-em-1' } as unknown as EntityManager;
    txManager2 = { id: 'tx-em-2' } as unknown as EntityManager;

    let txCounter = 0;
    const transactionImpl = async (...args: unknown[]) => {
      const cb = (typeof args[0] === 'function' ? args[0] : args[1]) as (
        em: EntityManager,
      ) => Promise<unknown>;
      txCounter += 1;
      return cb(txCounter === 1 ? txManager1 : txManager2);
    };

    dataSourceMock = {
      manager: rootManager,
      transaction: jest.fn(transactionImpl),
    };

    manager = new TypeOrmTransactionManager(dataSourceMock as unknown as DataSource);
  });

  it('returns root DataSource manager when outside a transaction', () => {
    expect(manager.getManager()).toBe(rootManager);
  });

  it('runs work inside a transaction without explicit isolation and binds EntityManager via ALS', async () => {
    let insideManager: EntityManager | undefined;

    const result = await manager.runInTransaction(async () => {
      insideManager = manager.getManager();
      return 'ok';
    });

    expect(result).toBe('ok');
    expect(insideManager).toBe(txManager1);
    expect(dataSourceMock.transaction).toHaveBeenCalledTimes(1);
    expect(typeof dataSourceMock.transaction.mock.calls[0][0]).toBe('function');
    expect(manager.getManager()).toBe(rootManager);
  });

  it('passes isolation level to DataSource.transaction when provided', async () => {
    await manager.runInTransaction(
      async () => {
        expect(manager.getManager()).toBe(txManager1);
      },
      { isolation: 'SERIALIZABLE' },
    );

    expect(dataSourceMock.transaction).toHaveBeenCalledWith('SERIALIZABLE', expect.any(Function));
  });

  it('reuses active outer transaction for nested runInTransaction calls', async () => {
    let outerEm: EntityManager | undefined;
    let innerEm: EntityManager | undefined;

    const output = await manager.runInTransaction(async () => {
      outerEm = manager.getManager();
      return manager.runInTransaction(
        async () => {
          innerEm = manager.getManager();
          return 123;
        },
        { isolation: 'SERIALIZABLE' },
      );
    });

    expect(output).toBe(123);
    expect(outerEm).toBe(txManager1);
    expect(innerEm).toBe(txManager1);
    expect(dataSourceMock.transaction).toHaveBeenCalledTimes(1);
    expect(manager.getManager()).toBe(rootManager);
  });

  it('isolates concurrent transactions across separate ALS contexts', async () => {
    const seen: Record<string, EntityManager> = {};

    await Promise.all([
      manager.runInTransaction(async () => {
        await Promise.resolve();
        seen.first = manager.getManager();
      }),
      manager.runInTransaction(async () => {
        await Promise.resolve();
        seen.second = manager.getManager();
      }),
    ]);

    expect(seen.first).toBe(txManager1);
    expect(seen.second).toBe(txManager2);
    expect(manager.getManager()).toBe(rootManager);
  });

  it('propagates errors and cleans up ALS context', async () => {
    await expect(
      manager.runInTransaction(async () => {
        expect(manager.getManager()).toBe(txManager1);
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');

    expect(manager.getManager()).toBe(rootManager);
  });
});
