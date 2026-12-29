import { GetCategoryStatisticsUseCase } from '@/reports/application/use-cases/get-category-statistics.use-case';
import { ReportsQueryPort } from '@/reports/application/ports/reports-query.port';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('GetCategoryStatisticsUseCase', () => {
  let useCase: GetCategoryStatisticsUseCase;
  let txManagerMock: jest.Mocked<TransactionManager>;
  let reportsQueryMock: jest.Mocked<Pick<ReportsQueryPort, 'sumCategoryEntries'>>;

  beforeEach(() => {
    txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()) as any,
    };

    reportsQueryMock = {
      sumCategoryEntries: jest.fn().mockResolvedValue([]),
    };

    useCase = new GetCategoryStatisticsUseCase(
      txManagerMock,
      reportsQueryMock as unknown as ReportsQueryPort,
    );
  });

  it('queries DEBIT entries for EXPENSE, computes percentages, and sorts descending', async () => {
    reportsQueryMock.sumCategoryEntries.mockResolvedValue([
      { accountId: 'acc-1', accountName: 'Transporte', sum: 100 },
      { accountId: 'acc-2', accountName: 'Alquiler', sum: 600 },
      { accountId: 'acc-3', accountName: 'Comida', sum: 300 },
    ]);

    const result = await useCase.execute('user-1', '2026-06', 'EXPENSE');

    expect(txManagerMock.runInTransaction).toHaveBeenCalledWith(expect.any(Function), {
      isolation: 'READ UNCOMMITTED',
    });
    expect(reportsQueryMock.sumCategoryEntries).toHaveBeenCalledWith(
      'user-1',
      '2026-06-01',
      '2026-06-30',
      'EXPENSE',
      'DEBIT',
    );
    expect(result).toEqual([
      { accountId: 'acc-2', accountName: 'Alquiler', amount: 600, percentage: 60 },
      { accountId: 'acc-3', accountName: 'Comida', amount: 300, percentage: 30 },
      { accountId: 'acc-1', accountName: 'Transporte', amount: 100, percentage: 10 },
    ]);
  });

  it('queries CREDIT entries for INCOME and handles leap-year February boundaries', async () => {
    reportsQueryMock.sumCategoryEntries.mockResolvedValue([
      { accountId: 'acc-inc-1', accountName: 'Salario', sum: 200 },
      { accountId: 'acc-inc-2', accountName: 'Freelance', sum: 100 },
    ]);

    const result = await useCase.execute('user-1', '2024-02', 'INCOME');

    expect(reportsQueryMock.sumCategoryEntries).toHaveBeenCalledWith(
      'user-1',
      '2024-02-01',
      '2024-02-29',
      'INCOME',
      'CREDIT',
    );
    expect(result).toEqual([
      { accountId: 'acc-inc-1', accountName: 'Salario', amount: 200, percentage: 66.67 },
      { accountId: 'acc-inc-2', accountName: 'Freelance', amount: 100, percentage: 33.33 },
    ]);
  });

  it('keeps percentage at 0 when grandTotal is 0 without producing NaN', async () => {
    reportsQueryMock.sumCategoryEntries.mockResolvedValue([
      { accountId: 'acc-1', accountName: 'Vacía', sum: 0 },
    ]);

    const result = await useCase.execute('user-1', '2026-06', 'EXPENSE');

    expect(result).toEqual([
      { accountId: 'acc-1', accountName: 'Vacía', amount: 0, percentage: 0 },
    ]);
  });
});
