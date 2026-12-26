import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DataSource, EntityManager } from 'typeorm';
import {
  TransactionManager,
  TransactionOptions,
} from '../../application/ports/transaction-manager.port';

@Injectable()
export class TypeOrmTransactionManager extends TransactionManager {
  private readonly als = new AsyncLocalStorage<EntityManager>();

  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  getManager(): EntityManager {
    return this.als.getStore() ?? this.dataSource.manager;
  }

  async runInTransaction<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T> {
    if (this.als.getStore()) {
      return work();
    }

    if (options?.isolation) {
      return this.dataSource.transaction(options.isolation, (em) => this.als.run(em, work));
    }

    return this.dataSource.transaction((em) => this.als.run(em, work));
  }
}
