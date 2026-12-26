import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '@/app.module';
import { CurrencyEntity } from '@/currencies/infrastructure/persistence/entities/currency.entity';
import { UserEntity } from '@/auth/infrastructure/persistence/entities/user.entity';

describe('Multi-Tenant Currencies (E2E)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let user1Token: string;
  let user2Token: string;
  let user1Id: string;
  let user2Id: string;
  let pygCurrency: CurrencyEntity;
  let usdCurrency: CurrencyEntity;
  let arsCurrency: CurrencyEntity;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();

    dataSource = app.get(DataSource);

    const suffix = Date.now();
    const res1 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Currency Tenant PYG',
        email: `curr_pyg_${suffix}@example.com`,
        password: 'Password123!',
      });
    expect(res1.status).toBe(201);
    user1Token = res1.body.access_token;
    user1Id = res1.body.user.id;

    const res2 = await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Currency Tenant ARS',
        email: `curr_ars_${suffix}@example.com`,
        password: 'Password123!',
      });
    expect(res2.status).toBe(201);
    user2Token = res2.body.access_token;
    user2Id = res2.body.user.id;

    const currencies = await dataSource.getRepository(CurrencyEntity).find();
    pygCurrency = currencies.find((c) => c.code === 'PYG')!;
    usdCurrency = currencies.find((c) => c.code === 'USD')!;
    arsCurrency = currencies.find((c) => c.code === 'ARS')!;

    expect(pygCurrency).toBeDefined();
    expect(usdCurrency).toBeDefined();
    expect(arsCurrency).toBeDefined();

    await dataSource
      .getRepository(UserEntity)
      .update({ id: user1Id }, { baseCurrencyId: pygCurrency.id });
    await dataSource
      .getRepository(UserEntity)
      .update({ id: user2Id }, { baseCurrencyId: arsCurrency.id });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('isolates base currency and exchange rate overrides per user across currencies and ledger transactions', async () => {
    const user1CurrenciesBefore = await request(app.getHttpServer())
      .get('/api/currencies')
      .set('Authorization', `Bearer ${user1Token}`);
    expect(user1CurrenciesBefore.status).toBe(200);

    const u1Pyg = user1CurrenciesBefore.body.find((c: any) => c.code === 'PYG');
    const u1UsdBefore = user1CurrenciesBefore.body.find((c: any) => c.code === 'USD');
    expect(u1Pyg).toMatchObject({ isBase: true, rateToBase: 1 });
    expect(u1UsdBefore).toMatchObject({ isBase: false, rateToBase: 7500 });

    const user2CurrenciesBefore = await request(app.getHttpServer())
      .get('/api/currencies')
      .set('Authorization', `Bearer ${user2Token}`);
    expect(user2CurrenciesBefore.status).toBe(200);

    const u2Ars = user2CurrenciesBefore.body.find((c: any) => c.code === 'ARS');
    const u2UsdBefore = user2CurrenciesBefore.body.find((c: any) => c.code === 'USD');
    expect(u2Ars).toMatchObject({ isBase: true, rateToBase: 1 });
    expect(u2UsdBefore).toMatchObject({ isBase: false, rateToBase: 1150 });

    // User 1 updates USD rate -> must NOT affect User 2
    const updateRes = await request(app.getHttpServer())
      .put(`/api/currencies/${usdCurrency.id}/rate`)
      .set('Authorization', `Bearer ${user1Token}`)
      .send({ rateToBase: 7850 });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body).toMatchObject({
      id: usdCurrency.id,
      code: 'USD',
      isBase: false,
      rateToBase: 7850,
    });

    const user1CurrenciesAfter = await request(app.getHttpServer())
      .get('/api/currencies')
      .set('Authorization', `Bearer ${user1Token}`);
    expect(user1CurrenciesAfter.body.find((c: any) => c.code === 'USD').rateToBase).toBe(7850);

    const user2CurrenciesAfter = await request(app.getHttpServer())
      .get('/api/currencies')
      .set('Authorization', `Bearer ${user2Token}`);
    expect(user2CurrenciesAfter.body.find((c: any) => c.code === 'USD').rateToBase).toBe(1150);

    // Reject rate != 1 on User 2's own base currency (ARS)
    const baseRateErr = await request(app.getHttpServer())
      .put(`/api/currencies/${arsCurrency.id}/rate`)
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ rateToBase: 2 });
    expect(baseRateErr.status).toBe(400);

    // Reject rate <= 0 and unknown currency
    const zeroRateErr = await request(app.getHttpServer())
      .put(`/api/currencies/${usdCurrency.id}/rate`)
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ rateToBase: 0 });
    expect(zeroRateErr.status).toBe(400);

    const notFoundErr = await request(app.getHttpServer())
      .put('/api/currencies/99999999-9999-4999-8999-999999999999/rate')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({ rateToBase: 1200 });
    expect(notFoundErr.status).toBe(404);

    // Create a USD cash account and an expense account for each user, post 10 USD transaction, verify amountBase isolation
    const setupUserAccounts = async (token: string, label: string) => {
      const cashRes = await request(app.getHttpServer())
        .post('/api/accounts')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: `USD Wallet ${label}`,
          type: 'ASSET',
          currencyId: usdCurrency.id,
          isCashOrBank: true,
        });
      expect(cashRes.status).toBe(201);

      const expRes = await request(app.getHttpServer())
        .post('/api/accounts')
        .set('Authorization', `Bearer ${token}`)
        .send({
          name: `USD Software ${label}`,
          type: 'EXPENSE',
          currencyId: usdCurrency.id,
        });
      expect(expRes.status).toBe(201);

      return { cashId: cashRes.body.id, expId: expRes.body.id };
    };

    const u1Acc = await setupUserAccounts(user1Token, 'U1');
    const u2Acc = await setupUserAccounts(user2Token, 'U2');

    const txDate = new Date().toISOString().slice(0, 10);

    const u1TxRes = await request(app.getHttpServer())
      .post('/api/transactions')
      .set('Authorization', `Bearer ${user1Token}`)
      .send({
        accountingDate: txDate,
        description: 'U1 USD purchase',
        entries: [
          { accountId: u1Acc.expId, entryType: 'DEBIT', amount: 10 },
          { accountId: u1Acc.cashId, entryType: 'CREDIT', amount: 10 },
        ],
      });
    expect(u1TxRes.status).toBe(201);
    expect(Number(u1TxRes.body.entries[0].rateAtDate)).toBe(7850);
    expect(Number(u1TxRes.body.entries[0].amountBase)).toBe(78500);

    const u2TxRes = await request(app.getHttpServer())
      .post('/api/transactions')
      .set('Authorization', `Bearer ${user2Token}`)
      .send({
        accountingDate: txDate,
        description: 'U2 USD purchase',
        entries: [
          { accountId: u2Acc.expId, entryType: 'DEBIT', amount: 10 },
          { accountId: u2Acc.cashId, entryType: 'CREDIT', amount: 10 },
        ],
      });
    expect(u2TxRes.status).toBe(201);
    expect(Number(u2TxRes.body.entries[0].rateAtDate)).toBe(1150);
    expect(Number(u2TxRes.body.entries[0].amountBase)).toBe(11500);
  });
});
