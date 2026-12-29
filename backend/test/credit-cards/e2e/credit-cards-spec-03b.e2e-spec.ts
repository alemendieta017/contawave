import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { addMonthsToPeriod, resolveTodayIso } from '@sistema-contable/shared';
import { AppModule } from '@/app.module';
import { CurrencyEntity } from '@/currencies/infrastructure/persistence/entities/currency.entity';
import { UserCurrencyRateEntity } from '@/currencies/infrastructure/persistence/entities/user-currency-rate.entity';

describe('Credit Cards Spec 03B (E2E)', () => {
  let app: INestApplication;
  let dataSource: DataSource;
  let accessToken: string;
  let userId: string;
  let pygCurrency: CurrencyEntity;
  let usdCurrency: CurrencyEntity;

  const suffix = Date.now();
  const userEmail = `cc_03b_e2e_${suffix}@example.com`;
  const userPassword = 'CreditCard03BPassword!';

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
    pygCurrency = currencies.find((c) => c.code === 'PYG')!;
    usdCurrency = currencies.find((c) => c.code === 'USD')!;

    const registerRes = await request(app.getHttpServer()).post('/api/v1/auth/register').send({
      fullName: 'CC Spec 03B E2E',
      email: userEmail,
      password: userPassword,
    });
    expect(registerRes.status).toBe(201);
    accessToken = registerRes.body.access_token;
    userId = registerRes.body.user.id;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  it('covers onboarding carve-out, 1-installment DB persistence, USD reclassification, plan PATCH, unified card PATCH, and blocked generic adjust-balance', async () => {
    const today = resolveTodayIso(180);
    const nextMonth = addMonthsToPeriod(today.slice(0, 7), 1);
    const nextNextMonth = addMonthsToPeriod(today.slice(0, 7), 2);
    const nextNextNextMonth = addMonthsToPeriod(today.slice(0, 7), 3);

    // Build real dates guaranteeing nextDueDate < nextClosingDate AND within 45 days
    const dueDateObj = new Date(Date.now() + 7 * 86_400_000);
    const closingDateObj = new Date(Date.now() + 20 * 86_400_000);
    const nextDueDate = dueDateObj.toISOString().slice(0, 10);
    const nextClosingDate = closingDateObj.toISOString().slice(0, 10);

    // 1. Complete onboarding with 4-data card + preexisting installments carve-out (no double counting!)
    const onbRes = await request(app.getHttpServer())
      .post('/api/v1/onboarding/complete?timezoneOffset=180')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        baseCurrencyId: pygCurrency.id,
        accounts: [{ name: 'Banco Itaú', currencyId: pygCurrency.id, initialBalance: 5000000 }],
        creditCards: [
          {
            name: 'Visa Onboarding',
            currencyId: pygCurrency.id,
            nextClosingDate,
            nextDueDate,
            creditLimit: 10000000,
            openingBalance: 2000000,
            preexistingInstallments: [
              {
                description: 'Heladera',
                startInstallmentNumber: 1,
                installmentsCount: 2,
                withInterest: false,
                interestPerInstallment: 0,
                firstStatementPeriod: nextMonth,
                installments: [
                  {
                    installmentNumber: 1,
                    targetStatementPeriod: nextMonth,
                    principalAmount: 500000,
                    interestAmount: 0,
                  },
                  {
                    installmentNumber: 2,
                    targetStatementPeriod: nextNextMonth,
                    principalAmount: 500000,
                    interestAmount: 0,
                  },
                ],
              },
            ],
          },
        ],
      });

    expect(onbRes.status).toBe(201);
    expect(onbRes.body.initialAssets).toBe(5000000);
    expect(onbRes.body.initialLiabilities).toBe(2000000);
    expect(onbRes.body.initialNetWorth).toBe(3000000);

    const summaryAfterOnb = await request(app.getHttpServer())
      .get('/api/accounts/summary')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(summaryAfterOnb.status).toBe(200);
    expect(Number(summaryAfterOnb.body.totalLiabilities)).toBe(2000000);
    const bankAcc = summaryAfterOnb.body.accounts.find(
      (a: { name: string }) => a.name === 'Banco Itaú',
    );
    expect(bankAcc).toBeDefined();

    // 2. Verify /api/credit-cards and /api/dashboard/summary surface nextPaymentDue
    const listRes = await request(app.getHttpServer())
      .get('/api/credit-cards?timezoneOffset=180')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(listRes.status).toBe(200);
    const onbCard = listRes.body.cards[0];
    expect(onbCard.name).toBe('Visa Onboarding');
    expect(onbCard.totalDebt).toBe(2000000);
    expect(onbCard.openingBalanceRemaining).toBe(1000000);
    expect(onbCard.canDelete).toBe(true);
    expect(onbCard.nextPaymentDue).toBeTruthy();

    const dashRes = await request(app.getHttpServer())
      .get('/api/dashboard/summary?timezoneOffset=180')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(dashRes.status).toBe(200);
    expect(
      dashRes.body.upcomingObligations.some(
        (o: { source: string; title: string }) =>
          o.source === 'CREDIT_CARD' && o.title === 'Visa Onboarding',
      ),
    ).toBe(true);

    // 3. Verify generic /api/accounts/:id/adjust-balance stays blocked for credit card liability account
    const blockedAdj = await request(app.getHttpServer())
      .post(`/api/accounts/${onbCard.liabilityAccountId}/adjust-balance`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        targetBalance: 1500000,
        adjustmentType: 'CAPITAL',
      });
    expect(blockedAdj.status).toBe(400);
    expect(blockedAdj.body.message).toMatch(/Tarjetas de Crédito/i);

    // 4. PATCH openCycleDates (no ledger entry created, canDelete stays true)
    const openDetailRes = await request(app.getHttpServer())
      .get(`/api/credit-cards/${onbCard.id}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`);
    const openCycle = openDetailRes.body.cycles.find(
      (c: { derivedStatus: string }) => c.derivedStatus === 'OPEN',
    );
    const movedClosing = new Date(Date.parse(`${openCycle.closingDate}T12:00:00Z`) + 2 * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const movedDue = new Date(Date.parse(`${movedClosing}T12:00:00Z`) + 14 * 86_400_000)
      .toISOString()
      .slice(0, 10);

    const patchDatesRes = await request(app.getHttpServer())
      .patch(`/api/credit-cards/${onbCard.id}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        openCycleDates: { closingDate: movedClosing, dueDate: movedDue },
      });
    expect(patchDatesRes.status).toBe(200);
    expect(patchDatesRes.body.card.totalDebt).toBe(2000000);
    expect(patchDatesRes.body.card.canDelete).toBe(true);
    expect(
      patchDatesRes.body.cycles.find((c: { period: string }) => c.period === openCycle.period)
        .closingDate,
    ).toBe(movedClosing);

    // 5. PATCH installment plan: skip a month and validate principal mismatch rejected
    const planId = openDetailRes.body.installmentPlans[0].id;
    const mismatchRes = await request(app.getHttpServer())
      .patch(`/api/credit-cards/${onbCard.id}/installment-plans/${planId}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        pendingInstallments: [
          {
            installmentNumber: 1,
            targetStatementPeriod: nextMonth,
            principalAmount: 600000,
            interestAmount: 0,
          },
        ],
      });
    expect(mismatchRes.status).toBe(400);

    const editPlanRes = await request(app.getHttpServer())
      .patch(`/api/credit-cards/${onbCard.id}/installment-plans/${planId}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        description: 'Heladera Editada',
        pendingInstallments: [
          {
            installmentNumber: 1,
            targetStatementPeriod: nextMonth,
            principalAmount: 500000,
            interestAmount: 10000,
          },
          {
            installmentNumber: 2,
            targetStatementPeriod: nextNextNextMonth, // skipped nextNextMonth!
            principalAmount: 500000,
            interestAmount: 10000,
          },
        ],
      });
    expect(editPlanRes.status).toBe(200);
    expect(editPlanRes.body.installmentPlans[0].description).toBe('Heladera Editada');
    expect(editPlanRes.body.installmentPlans[0].installments[1].targetStatementPeriod).toBe(
      nextNextNextMonth,
    );
    // Invariant 2.8: unposted A1 interest (20k) does NOT inflate totalDebt!
    expect(editPlanRes.body.card.totalDebt).toBe(2000000);

    // 6. PATCH balanceAdjustment with CAPITAL_ADJUSTMENT (+200k) and CASH_TRANSFER negative (-1.2M)
    const adjIncRes = await request(app.getHttpServer())
      .patch(`/api/credit-cards/${onbCard.id}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        balanceAdjustment: {
          targetTotalDebt: 2200000,
          counterpartType: 'CAPITAL_ADJUSTMENT',
          note: 'Comisión bancaria',
        },
      });
    expect(adjIncRes.status).toBe(200);
    expect(adjIncRes.body.card.totalDebt).toBe(2200000);

    const adjPayRes = await request(app.getHttpServer())
      .patch(`/api/credit-cards/${onbCard.id}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        balanceAdjustment: {
          targetTotalDebt: 1000000,
          counterpartType: 'CASH_TRANSFER',
          counterpartAccountId: bankAcc.id,
        },
      });
    expect(adjPayRes.status).toBe(200);
    expect(adjPayRes.body.card.totalDebt).toBe(1000000);

    // 7. Create a clean post-closing card and delete it cleanly (canDelete === true)
    const cleanCardRes = await request(app.getHttpServer())
      .post('/api/credit-cards?timezoneOffset=180')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'Mastercard Temp',
        currencyId: pygCurrency.id,
        nextClosingDate,
        nextDueDate,
        openingMode: 'EXISTING',
        openingBalance: 500000,
        counterpartType: 'CAPITAL_ADJUSTMENT',
      });
    expect(cleanCardRes.status).toBe(201);
    expect(cleanCardRes.body.card.canDelete).toBe(true);
    const delRes = await request(app.getHttpServer())
      .delete(`/api/credit-cards/${cleanCardRes.body.card.id}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.action).toBe('DELETED');

    // 8. USD card + 1-installment reclassification after FX rate change (tests DB migration CHK >= 1 + FX invariance!)
    const rateRepo = dataSource.getRepository(UserCurrencyRateEntity);
    await rateRepo.save(
      rateRepo.create({
        userId,
        currencyId: usdCurrency.id,
        rateToBase: 7500,
      }),
    );

    const usdCardRes = await request(app.getHttpServer())
      .post('/api/credit-cards?timezoneOffset=180')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'Visa USD',
        currencyId: usdCurrency.id,
        nextClosingDate,
        nextDueDate,
        openingMode: 'EXISTING',
        openingBalance: 100, // 100 USD @ 7500 = 750,000 PYG
        counterpartType: 'CAPITAL_ADJUSTMENT',
      });
    expect(usdCardRes.status).toBe(201);

    const beforeSummary = await request(app.getHttpServer())
      .get('/api/accounts/summary')
      .set('Authorization', `Bearer ${accessToken}`);
    const liabBeforeBase = Number(beforeSummary.body.totalLiabilities);

    // Change USD FX rate to 8000 before reclassifying
    await rateRepo.update({ userId, currencyId: usdCurrency.id }, { rateToBase: 8000 });

    const reclassRes = await request(app.getHttpServer())
      .post(`/api/credit-cards/${usdCardRes.body.card.id}/installment-plans?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        description: 'Única cuota restante',
        purchaseDate: today,
        totalCapital: 100,
        startInstallmentNumber: 1,
        installmentsCount: 1, // validates migration CHK_cc_installment_plans_count >= 1!
        firstStatementPeriod: nextMonth,
        isPreexisting: true,
        reclassifyFromOpeningBalance: true,
      });
    expect(reclassRes.status).toBe(201);
    expect(reclassRes.body.card.totalDebt).toBe(100);
    expect(reclassRes.body.card.openingTransactionId).toBeNull();
    expect(reclassRes.body.installmentPlans[0].installmentsCount).toBe(1);

    const afterSummary = await request(app.getHttpServer())
      .get('/api/accounts/summary')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(Number(afterSummary.body.totalLiabilities)).toBe(liabBeforeBase);

    // 9. Spec 03E: PUT statements/:period, JIT due-interest materialization, free Ledger edit/delete, and POST cancel-pending
    const pastClosing = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10);
    const pastDue = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const currentMonth = today.slice(0, 7);
    const jitCardRes = await request(app.getHttpServer())
      .post('/api/credit-cards?timezoneOffset=180')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        name: 'Visa 03E JIT',
        currencyId: pygCurrency.id,
        defaultClosingDay: 31,
        defaultDueDay: 10,
        openingMode: 'NEW',
        openingDate: pastClosing,
      });
    expect(jitCardRes.status).toBe(201);
    const jitCardId = jitCardRes.body.card.id;

    // Create 3-installment plan with interest starting currentMonth (still open since closing day = 31 >= today)
    const jitPlanRes = await request(app.getHttpServer())
      .post(`/api/credit-cards/${jitCardId}/installment-plans?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        description: 'Audio 03E',
        purchaseDate: pastClosing,
        totalCapital: 900000,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        firstStatementPeriod: currentMonth,
        withInterest: true,
        interestInputMode: 'PER_INSTALLMENT',
        interestAmountPerInstallment: 15000,
        isPreexisting: true,
        reclassifyFromOpeningBalance: false,
      });
    expect(jitPlanRes.status).toBe(201);
    const jitPlanId = jitPlanRes.body.installmentPlans[0].id;

    // Advance current month closing date to <= today via PUT /statements/:period to trigger JIT interest materialization
    const adjustRes = await request(app.getHttpServer())
      .put(`/api/credit-cards/${jitCardId}/statements/${currentMonth}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        closingDate: pastClosing,
        dueDate: pastDue,
        minimumPayment: 100000,
        closingCharges: [],
      });
    expect(adjustRes.status).toBe(200);
    const firstInst = adjustRes.body.installmentPlans[0].installments[0];
    expect(firstInst.interestPostingState).toBe('POSTED');
    expect(firstInst.interestTransactionId).toBeTruthy();

    // Free Ledger delete of posted interest transaction (no subledger lock, and JIT does NOT recreate it!)
    const delIntRes = await request(app.getHttpServer())
      .delete(`/api/transactions/${firstInst.interestTransactionId}`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(delIntRes.status).toBe(200);

    const afterDelDetail = await request(app.getHttpServer())
      .get(`/api/credit-cards/${jitCardId}?timezoneOffset=180`)
      .set('Authorization', `Bearer ${accessToken}`);
    expect(afterDelDetail.status).toBe(200);
    expect(afterDelDetail.body.installmentPlans[0].installments[0].interestPostingState).toBe(
      'POSTED',
    );
    expect(
      afterDelDetail.body.installmentPlans[0].installments[0].interestTransactionId,
    ).toBeNull();

    // Cancel pending future installments (ACCELERATE) finishes plan and clears futureInstallments
    const cancelRes = await request(app.getHttpServer())
      .post(
        `/api/credit-cards/${jitCardId}/installment-plans/${jitPlanId}/cancel-pending?timezoneOffset=180`,
      )
      .set('Authorization', `Bearer ${accessToken}`)
      .send({
        mode: 'ACCELERATE',
        effectiveDate: today,
        feeAmount: 0,
      });
    expect(cancelRes.status).toBe(201);
    expect(cancelRes.body.installmentPlans[0].status).toBe('FINISHED');
    expect(cancelRes.body.card.futureInstallments).toBe(0);
    expect(cancelRes.body.card.totalDebt).toBe(900000);
  });
});
