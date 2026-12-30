import { TypeOrmReportsQuery } from '@/reports/infrastructure/persistence/queries/typeorm-reports.query';
import { TypeOrmTransactionManager } from '@/shared/infrastructure/database/typeorm-transaction-manager';

describe('TypeOrmReportsQuery.findLatestCashClosingBalancesBeforeDate', () => {
  let queryMock: jest.Mock;
  let reportsQuery: TypeOrmReportsQuery;

  beforeEach(() => {
    queryMock = jest.fn().mockResolvedValue([]);
    const txManager = {
      getManager: () => ({ query: queryMock }),
    } as unknown as TypeOrmTransactionManager;
    reportsQuery = new TypeOrmReportsQuery(txManager);
  });

  it('returns empty array without executing SQL when accountIds is explicitly empty', async () => {
    const result = await reportsQuery.findLatestCashClosingBalancesBeforeDate(
      'user-1',
      '2030-01-01',
      [],
    );

    expect(result).toEqual([]);
    expect(queryMock).not.toHaveBeenCalled();
  });

  it('queries latest strictly prior closing balances for given liquid accountIds and preserves zero/negative signs', async () => {
    queryMock.mockResolvedValue([
      { accountId: 'acc-bank', closingBalance: '3000000.0000' },
      { accountId: 'acc-cash', closingBalance: '0.0000' },
      { accountId: 'acc-overdraft', closingBalance: '-500000.0000' },
    ]);

    const result = await reportsQuery.findLatestCashClosingBalancesBeforeDate(
      'user-1',
      '2030-01-01',
      ['acc-bank', 'acc-cash', 'acc-overdraft'],
    );

    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('SELECT DISTINCT ON (apb."account_id")');
    expect(sql).toContain('p."user_id" = $1');
    expect(sql).toContain('a."user_id" = $1');
    expect(sql).toContain('a."is_cash_or_bank" = true');
    expect(sql).toContain('p."start_date" < $2::date');
    expect(sql).toContain('AND apb."account_id" = ANY($3::uuid[])');
    expect(sql).toContain('ORDER BY apb."account_id", p."start_date" DESC, p."name" DESC');
    expect(params).toEqual(['user-1', '2030-01-01', ['acc-bank', 'acc-cash', 'acc-overdraft']]);

    expect(result).toEqual([
      { accountId: 'acc-bank', closingBalance: 3000000 },
      { accountId: 'acc-cash', closingBalance: 0 },
      { accountId: 'acc-overdraft', closingBalance: -500000 },
    ]);
  });

  it('omits account filter clause when accountIds is undefined', async () => {
    queryMock.mockResolvedValue([{ accountId: 'acc-bank', closingBalance: 1500 }]);

    const result = await reportsQuery.findLatestCashClosingBalancesBeforeDate(
      'user-1',
      '2030-01-01',
    );

    expect(queryMock).toHaveBeenCalledTimes(1);
    const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
    expect(sql).not.toContain('ANY($3::uuid[])');
    expect(params).toEqual(['user-1', '2030-01-01']);
    expect(result).toEqual([{ accountId: 'acc-bank', closingBalance: 1500 }]);
  });

  it('handles findPeriodByIdOrName for uuid, period name, and invalid input', async () => {
    const uuid = '11111111-1111-1111-1111-111111111111';
    queryMock.mockResolvedValueOnce([{ id: uuid, name: '2026-01' }]);
    expect(await reportsQuery.findPeriodByIdOrName('user-1', uuid)).toEqual({
      id: uuid,
      name: '2026-01',
    });

    queryMock.mockResolvedValueOnce([]);
    expect(await reportsQuery.findPeriodByIdOrName('user-1', uuid)).toBeNull();

    queryMock.mockResolvedValueOnce([{ id: 'p-1', name: '2026-01' }]);
    expect(await reportsQuery.findPeriodByIdOrName('user-1', '2026-01')).toEqual({
      id: 'p-1',
      name: '2026-01',
    });

    queryMock.mockResolvedValueOnce([]);
    expect(await reportsQuery.findPeriodByIdOrName('user-1', '2026-02')).toBeNull();

    expect(await reportsQuery.findPeriodByIdOrName('user-1', 'invalid')).toBeNull();
  });

  it('handles findPeriodsByIdsOrNames for empty, uuid, and name inputs', async () => {
    expect(await reportsQuery.findPeriodsByIdsOrNames('user-1', [])).toEqual([]);

    const uuid = '11111111-1111-1111-1111-111111111111';
    queryMock
      .mockResolvedValueOnce([{ id: uuid, name: '2026-01' }])
      .mockResolvedValueOnce([{ id: 'p-2', name: '2026-02' }]);
    const merged = await reportsQuery.findPeriodsByIdsOrNames('user-1', [uuid, '2026-02']);
    expect(merged).toHaveLength(2);

    queryMock.mockResolvedValueOnce([{ id: 'p-3', name: '2026-03' }]);
    const byNameOnly = await reportsQuery.findPeriodsByIdsOrNames('user-1', ['2026-03']);
    expect(byNameOnly).toHaveLength(1);
  });

  it('handles period lookup helpers and findUserAccounts with and without types', async () => {
    queryMock.mockResolvedValueOnce([{ id: 'p-1' }]);
    expect(await reportsQuery.findPeriodContainingDate('user-1', '2026-01-15')).toEqual({
      id: 'p-1',
    });
    queryMock.mockResolvedValueOnce([]);
    expect(await reportsQuery.findPeriodContainingDate('user-1', '2026-01-15')).toBeNull();

    queryMock.mockResolvedValueOnce([{ id: 'p-prev' }]);
    expect(await reportsQuery.findLatestPeriodBeforeDate('user-1', '2026-02-01')).toEqual({
      id: 'p-prev',
    });
    queryMock.mockResolvedValueOnce([]);
    expect(await reportsQuery.findLatestPeriodBeforeDate('user-1', '2026-02-01')).toBeNull();

    queryMock.mockResolvedValueOnce([{ id: 'p-closed' }]);
    expect(await reportsQuery.findLatestClosedPeriod('user-1')).toEqual({ id: 'p-closed' });
    queryMock.mockResolvedValueOnce([]);
    expect(await reportsQuery.findLatestClosedPeriod('user-1')).toBeNull();

    queryMock.mockResolvedValueOnce([{ id: 'p-1' }]);
    expect(await reportsQuery.findAllPeriodsOrdered('user-1')).toEqual([{ id: 'p-1' }]);

    queryMock.mockResolvedValueOnce([{ id: 'p-start' }]);
    expect(await reportsQuery.findPeriodByStartOrName('user-1', '2026-01-01', '2026-01')).toEqual({
      id: 'p-start',
    });
    queryMock.mockResolvedValueOnce([]);
    expect(
      await reportsQuery.findPeriodByStartOrName('user-1', '2026-01-01', '2026-01'),
    ).toBeNull();

    queryMock.mockResolvedValueOnce([{ id: 'acc-1' }]);
    expect(await reportsQuery.findUserAccounts('user-1', ['ASSET'])).toEqual([{ id: 'acc-1' }]);

    queryMock.mockResolvedValueOnce([{ id: 'acc-2' }]);
    expect(await reportsQuery.findUserAccounts('user-1')).toEqual([{ id: 'acc-2' }]);
  });
});
