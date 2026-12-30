import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '@/app.module';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';

describe('Cash Flow Future Opening Balance (E2E)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let ensurePeriodService: EnsurePeriodService;

  let userAId: string;
  let userAToken: string;
  let userBId: string;
  let userBToken: string;
  let currencyId: string;
  let bankAccountId: string;
  let cashAccountId: string;
  let stocksAccountId: string;

  const insertAccount = async (
    userId: string,
    name: string,
    isCashOrBank: boolean,
  ): Promise<string> => {
    const rows = (await dataSource.query(
      `INSERT INTO "accounts" ("user_id", "name", "type", "currency_id", "is_cash_or_bank", "status")
       VALUES ($1, $2, 'ASSET', $3, $4, 'ACTIVE')
       RETURNING "id"`,
      [userId, name, currencyId, isCashOrBank],
    )) as Array<{ id: string }>;
    return rows[0].id;
  };

  const insertPeriod = async (
    userId: string,
    name: string,
    startDate: string,
    endDate: string,
    status: 'OPEN' | 'CLOSED' | 'PLANNING',
  ): Promise<string> => {
    const rows = (await dataSource.query(
      `INSERT INTO "periods" ("user_id", "name", "start_date", "end_date", "status")
       VALUES ($1, $2, $3, $4, $5)
       RETURNING "id"`,
      [userId, name, startDate, endDate, status],
    )) as Array<{ id: string }>;
    return rows[0].id;
  };

  const insertSnapshot = async (
    accountId: string,
    periodId: string,
    openingBalance: number,
    closingBalance: number,
  ): Promise<void> => {
    await dataSource.query(
      `INSERT INTO "account_period_balances" ("account_id", "period_id", "opening_balance", "total_debits", "total_credits", "closing_balance")
       VALUES ($1, $2, $3, 0, 0, $4)`,
      [accountId, periodId, openingBalance, closingBalance],
    );
  };

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    ensurePeriodService = moduleFixture.get(EnsurePeriodService);

    const suffix = Date.now();
    const resA = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'SCO61 Tenant A',
        email: `sco61_a_${suffix}@example.com`,
        password: 'Password123!',
      });
    userAToken = resA.body.access_token;
    userAId = resA.body.user.id;

    const resB = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'SCO61 Tenant B',
        email: `sco61_b_${suffix}@example.com`,
        password: 'Password123!',
      });
    userBToken = resB.body.access_token;
    userBId = resB.body.user.id;

    const currRes = await request(app.getHttpServer())
      .get('/api/currencies')
      .set('Authorization', `Bearer ${userAToken}`);
    currencyId = currRes.body[0].id;

    // Seed User A accounts and snapshots through 2027-12
    bankAccountId = await insertAccount(userAId, 'Banco SCO61', true);
    cashAccountId = await insertAccount(userAId, 'Efectivo SCO61', true);
    stocksAccountId = await insertAccount(userAId, 'Acciones SCO61', false);

    const nov2027 = await insertPeriod(userAId, '2027-11', '2027-11-01', '2027-11-30', 'CLOSED');
    const dec2027 = await insertPeriod(userAId, '2027-12', '2027-12-01', '2027-12-31', 'CLOSED');

    await insertSnapshot(bankAccountId, nov2027, 2500000, 2500000);
    await insertSnapshot(cashAccountId, nov2027, 1000000, 1000000);
    await insertSnapshot(bankAccountId, dec2027, 2500000, 3000000);
    await insertSnapshot(cashAccountId, dec2027, 1000000, 0);
    await insertSnapshot(stocksAccountId, dec2027, 10000000, 10000000);
  });

  afterAll(async () => {
    if (dataSource && dataSource.isInitialized) {
      const userIds = [userAId, userBId].filter(Boolean);
      if (userIds.length > 0) {
        await dataSource.query(
          `DELETE FROM "account_period_balances"
           WHERE "period_id" IN (SELECT "id" FROM "periods" WHERE "user_id" = ANY($1::uuid[]))`,
          [userIds],
        );
        await dataSource.query(`DELETE FROM "periods" WHERE "user_id" = ANY($1::uuid[])`, [
          userIds,
        ]);
        await dataSource.query(`DELETE FROM "accounts" WHERE "user_id" = ANY($1::uuid[])`, [
          userIds,
        ]);
        await dataSource.query(`DELETE FROM "users" WHERE "id" = ANY($1::uuid[])`, [userIds]);
      }
    }
    if (app) {
      await app.close();
    }
  });

  it('carries forward latest liquid closing balance in annual and rolling modes without creating orphan PLANNING periods or leaking across tenants', async () => {
    const annualRes = await request(app.getHttpServer())
      .get('/api/reports/cash-flow/real-vs-projected')
      .query({ startPeriod: '2030-01', months: 12, rolling: 'false' })
      .set('Authorization', `Bearer ${userAToken}`);

    expect(annualRes.status).toBe(200);
    expect(annualRes.body.months).toHaveLength(12);
    expect(annualRes.body.months[0].initialCash).toBe(3000000);
    for (let i = 1; i < annualRes.body.months.length; i++) {
      expect(annualRes.body.months[i].initialCash).toBe(annualRes.body.months[i - 1].finalCash);
    }

    const rollingRes = await request(app.getHttpServer())
      .get('/api/reports/cash-flow/real-vs-projected')
      .query({ startPeriod: '2030-01', months: 4, rolling: 'true' })
      .set('Authorization', `Bearer ${userAToken}`);

    expect(rollingRes.status).toBe(200);
    expect(rollingRes.body.months).toHaveLength(4);
    expect(rollingRes.body.months[0].initialCash).toBe(3000000);

    // No orphan PLANNING periods >= 2028-01 should have been created by the GET requests
    const createdPeriods = (await dataSource.query(
      `SELECT "name", "status" FROM "periods" WHERE "user_id" = $1 AND "name" >= '2028-01'`,
      [userAId],
    )) as Array<{ name: string; status: string }>;
    expect(createdPeriods).toHaveLength(0);

    // Tenant B isolation: sees 0, never User A's 3.000.000
    const tenantBRes = await request(app.getHttpServer())
      .get('/api/reports/cash-flow/real-vs-projected')
      .query({ startPeriod: '2030-01', months: 12, rolling: 'false' })
      .set('Authorization', `Bearer ${userBToken}`);

    expect(tenantBRes.status).toBe(200);
    expect(tenantBRes.body.months[0].initialCash).toBe(0);

    // EnsurePeriodService still carries forward 3.000.000 cleanly to 2030-01
    const ensured = await ensurePeriodService.ensurePeriod(userAId, '2030-01');
    const balances = (await dataSource.query(
      `SELECT "opening_balance"::float8 AS "openingBalance"
       FROM "account_period_balances" apb
       INNER JOIN "accounts" a ON a."id" = apb."account_id"
       WHERE apb."period_id" = $1 AND a."is_cash_or_bank" = true`,
      [ensured.id],
    )) as Array<{ openingBalance: number }>;
    const totalOpening = balances.reduce((acc, row) => acc + Number(row.openingBalance), 0);
    expect(totalOpening).toBe(3000000);
  });

  it('AC-05 (partial PLANNING snapshot): preserves explicit openingBalance=0 and falls back only for missing liquid accounts', async () => {
    const jan2031 = await insertPeriod(userAId, '2031-01', '2031-01-01', '2031-01-31', 'PLANNING');
    // Only Cash has an explicit snapshot in 2031-01 (with openingBalance = 0).
    // Bank has NO snapshot in 2031-01, so it must carry forward 3.000.000 from 2027-12.
    await insertSnapshot(cashAccountId, jan2031, 0, 0);

    const res = await request(app.getHttpServer())
      .get('/api/reports/cash-flow/real-vs-projected')
      .query({ startPeriod: '2031-01', months: 12, rolling: 'false' })
      .set('Authorization', `Bearer ${userAToken}`);

    expect(res.status).toBe(200);
    expect(res.body.months[0].initialCash).toBe(3000000);

    // Override Bank explicitly with 123456 in 2031-01; explicit openingBalance must win over fallback
    await insertSnapshot(bankAccountId, jan2031, 123456, 123456);
    const resExplicit = await request(app.getHttpServer())
      .get('/api/reports/cash-flow/real-vs-projected')
      .query({ startPeriod: '2031-01', months: 12, rolling: 'false' })
      .set('Authorization', `Bearer ${userAToken}`);

    expect(resExplicit.status).toBe(200);
    expect(resExplicit.body.months[0].initialCash).toBe(123456);
  });

  it('AC-06 (negative overdraft & pre-history): preserves negative closing balance and returns 0 before first snapshot', async () => {
    const negRes = await request(app.getHttpServer())
      .get('/api/reports/cash-flow/real-vs-projected')
      .query({ startPeriod: '2024-01', months: 12, rolling: 'false' })
      .set('Authorization', `Bearer ${userAToken}`);
    expect(negRes.status).toBe(200);
    expect(negRes.body.months[0].initialCash).toBe(0);

    // Create a dedicated user with negative liquid closing balance in 2027-12
    const suffix = Date.now();
    const resNeg = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'SCO61 Negative Tenant',
        email: `sco61_neg_${suffix}@example.com`,
        password: 'Password123!',
      });
    const negUserId = resNeg.body.user.id as string;
    const negToken = resNeg.body.access_token as string;
    try {
      const overdraftBank = await insertAccount(negUserId, 'Cuenta Sobregirada', true);
      const dec2027 = await insertPeriod(
        negUserId,
        '2027-12',
        '2027-12-01',
        '2027-12-31',
        'CLOSED',
      );
      await insertSnapshot(overdraftBank, dec2027, 0, -500000);

      const futureRes = await request(app.getHttpServer())
        .get('/api/reports/cash-flow/real-vs-projected')
        .query({ startPeriod: '2030-01', months: 12, rolling: 'false' })
        .set('Authorization', `Bearer ${negToken}`);

      expect(futureRes.status).toBe(200);
      expect(futureRes.body.months[0].initialCash).toBe(-500000);
    } finally {
      await dataSource.query(
        `DELETE FROM "account_period_balances"
         WHERE "period_id" IN (SELECT "id" FROM "periods" WHERE "user_id" = $1)`,
        [negUserId],
      );
      await dataSource.query(`DELETE FROM "periods" WHERE "user_id" = $1`, [negUserId]);
      await dataSource.query(`DELETE FROM "accounts" WHERE "user_id" = $1`, [negUserId]);
      await dataSource.query(`DELETE FROM "users" WHERE "id" = $1`, [negUserId]);
    }
  });
});
