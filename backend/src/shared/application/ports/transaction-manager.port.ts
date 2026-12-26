export type TransactionIsolationLevel =
  | 'READ UNCOMMITTED'
  | 'READ COMMITTED'
  | 'REPEATABLE READ'
  | 'SERIALIZABLE';

export interface TransactionOptions {
  isolation?: TransactionIsolationLevel;
}

export abstract class TransactionManager {
  abstract runInTransaction<T>(work: () => Promise<T>, options?: TransactionOptions): Promise<T>;
}
