import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import * as request from 'supertest';
import * as cookieParser from 'cookie-parser';
import { DataSource } from 'typeorm';
import {
  AuthErrorCode,
  DEFAULT_STARTER_ACCOUNTS,
  FACTORY_RESET_PHRASE,
  ONBOARDING_DEFAULT_CATEGORIES,
} from '@sistema-contable/shared';
import { AppModule } from '@/app.module';
import { CurrencyEntity } from '@/currencies/infrastructure/persistence/entities/currency.entity';

describe('Onboarding Completion (E2E)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let accessToken: string;
  let arsCurrency: CurrencyEntity;
  let usdCurrency: CurrencyEntity;

  const suffix = Date.now();
  const userEmail = `onboarding_e2e_${suffix}@example.com`;
  const userPassword = 'OnboardingPassword123!';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.useGlobalPipes(new ValidationPipe({ transform: true }));
    await app.init();

    dataSource = app.get(DataSource);

    const currencies = await dataSource.getRepository(CurrencyEntity).find();
    arsCurrency = currencies.find((c) => c.code === 'ARS')!;
    usdCurrency = currencies.find((c) => c.code === 'USD')!;

    expect(arsCurrency).toBeDefined();
    expect(usdCurrency).toBeDefined();

    const registerRes = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'Onboarding E2E User',
      email: userEmail,
      password: userPassword,
    });

    expect(registerRes.status).toBe(201);
    expect(registerRes.body.user.isOnboarded).toBe(false);
    accessToken = registerRes.body.access_token;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('completes onboarding atomically with ARS, $0 skip, and 1 credit card, blocks replay with 409, and supports re-onboarding after Factory Reset', async () => {
    // 1. Reject invalid payload with 400
    const badRes = await request(app.getHttpServer())
      .post('/api/v1/onboarding/complete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        baseCurrencyId: arsCurrency.id,
        accounts: [{ name: 'Efectivo', currencyId: arsCurrency.id, initialBalance: -50 }],
      });
    expect(badRes.status).toBe(400);

    // 2. Complete onboarding with ARS, Efectivo en mano = 25000, Mercado Pago = 0, and Visa Santander = 10000
    const completeRes = await request(app.getHttpServer())
      .post('/api/v1/onboarding/complete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        baseCurrencyId: arsCurrency.id,
        accounts: [
          { name: 'Efectivo en mano', currencyId: arsCurrency.id, initialBalance: 25000 },
          { name: 'Mercado Pago', currencyId: arsCurrency.id, initialBalance: 0 },
        ],
        creditCards: [
          {
            name: 'Visa Santander',
            currencyId: arsCurrency.id,
            defaultClosingDay: 20,
            defaultDueDay: 5,
            creditLimit: 500000,
            openingBalance: 10000,
          },
        ],
      });

    expect(completeRes.status).toBe(201);
    expect(completeRes.body).toMatchObject({
      success: true,
      initialAssets: 25000,
      initialLiabilities: 10000,
      initialNetWorth: 15000,
      accountsCreated: 2,
      creditCardsCreated: 1,
      user: {
        email: userEmail,
        isOnboarded: true,
        hasPassword: true,
        baseCurrencyId: arsCurrency.id,
        baseCurrency: {
          id: arsCurrency.id,
          code: 'ARS',
          isBase: true,
          rateToBase: 1,
        },
      },
    });
    expect(completeRes.body.openingTransactionId).toEqual(expect.any(String));

    // 3. Verify GET /api/accounts/summary reflects exact assets, liabilities, netWorth, starter accounts & categories
    const summaryRes = await request(app.getHttpServer())
      .get('/api/accounts/summary')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.totalAssets).toBe(25000);
    expect(summaryRes.body.totalLiabilities).toBe(10000);
    expect(summaryRes.body.netWorth).toBe(15000);

    const accountNames = summaryRes.body.accounts.map((a: { name: string }) => a.name);
    expect(accountNames).toContain('Efectivo en mano');
    expect(accountNames).toContain('Mercado Pago');
    for (const def of DEFAULT_STARTER_ACCOUNTS) {
      expect(accountNames).toContain(def.name);
    }
    for (const cat of ONBOARDING_DEFAULT_CATEGORIES) {
      expect(accountNames).toContain(cat.name);
    }

    // 4. Verify GET /api/transactions has balanced double-entry transactions
    const txRes = await request(app.getHttpServer())
      .get('/api/transactions')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(txRes.status).toBe(200);
    const openingTx = txRes.body.find(
      (tx: { id: string }) => tx.id === completeRes.body.openingTransactionId,
    );
    expect(openingTx).toBeDefined();
    expect(openingTx.description).toBe('Saldos iniciales de onboarding');
    // Only Efectivo en mano (DEBIT) + Capital (CREDIT); Mercado Pago ($0) must NOT be included
    expect(openingTx.entries).toHaveLength(2);

    for (const tx of txRes.body) {
      const debits = tx.entries
        .filter((e: { entryType: string }) => e.entryType === 'DEBIT')
        .reduce((s: number, e: { amountBase: number | string }) => s + Number(e.amountBase), 0);
      const credits = tx.entries
        .filter((e: { entryType: string }) => e.entryType === 'CREDIT')
        .reduce((s: number, e: { amountBase: number | string }) => s + Number(e.amountBase), 0);
      expect(Math.abs(debits - credits)).toBeLessThan(0.0001);
    }

    // 5. Verify GET /api/periods has 12 periods for the current year
    const periodsRes = await request(app.getHttpServer())
      .get('/api/periods')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(periodsRes.status).toBe(200);
    expect(periodsRes.body).toHaveLength(12);

    // 6. Verify GET /api/credit-cards returns the created card with debt 10000
    const cardsRes = await request(app.getHttpServer())
      .get('/api/credit-cards')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(cardsRes.status).toBe(200);
    expect(cardsRes.body.cards).toHaveLength(1);
    expect(cardsRes.body.cards[0]).toMatchObject({
      name: 'Visa Santander',
      totalDebt: 10000,
    });

    // 7. Replay must fail with 409 Conflict (ONBOARDING_ALREADY_COMPLETED)
    const replayRes = await request(app.getHttpServer())
      .post('/api/v1/onboarding/complete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        baseCurrencyId: usdCurrency.id,
        accounts: [{ name: 'Another', currencyId: usdCurrency.id, initialBalance: 100 }],
      });
    expect(replayRes.status).toBe(409);
    expect(replayRes.body.code).toBe(AuthErrorCode.ONBOARDING_ALREADY_COMPLETED);

    // 8. Factory Reset resets isOnboarded back to false
    const resetRes = await request(app.getHttpServer())
      .post('/api/v1/danger-zone/reset-data')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        confirmationPhrase: FACTORY_RESET_PHRASE,
        currentPassword: userPassword,
      });
    expect(resetRes.status).toBe(201);

    const meAfterReset = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(meAfterReset.status).toBe(200);
    expect(meAfterReset.body.isOnboarded).toBe(false);

    // 9. Re-onboard cleanly with USD and $0 initial balances (idempotent 12-period handling)
    const reOnboardRes = await request(app.getHttpServer())
      .post('/api/v1/onboarding/complete')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        baseCurrencyId: usdCurrency.id,
        accounts: [{ name: 'Wise USD', currencyId: usdCurrency.id, initialBalance: 0 }],
        creditCards: [],
      });

    expect(reOnboardRes.status).toBe(201);
    expect(reOnboardRes.body).toMatchObject({
      success: true,
      initialAssets: 0,
      initialLiabilities: 0,
      initialNetWorth: 0,
      openingTransactionId: null,
      accountsCreated: 1,
      creditCardsCreated: 0,
      user: {
        isOnboarded: true,
        baseCurrencyId: usdCurrency.id,
        baseCurrency: {
          id: usdCurrency.id,
          code: 'USD',
          isBase: true,
          rateToBase: 1,
        },
      },
    });

    const periodsAfterReOnboard = await request(app.getHttpServer())
      .get('/api/periods')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(periodsAfterReOnboard.status).toBe(200);
    expect(periodsAfterReOnboard.body).toHaveLength(12);
  });
});
