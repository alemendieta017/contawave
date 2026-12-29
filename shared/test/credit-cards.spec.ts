import {
  addMonthsToPeriod,
  buildCreditCardCycleWindows,
  buildCreditCardDeleteBlockReason,
  buildCreditCardInstallmentSchedule,
  clampDayToMonth,
  CloseOrAdjustStatementRequestSchema,
  ClosingChargeInputSchema,
  comparePeriods,
  computeCreditCardNextPaymentDue,
  computeCreditCardPaymentPlan,
  computeCreditCardsPortfolioKpis,
  computeCreditCardStatementChain,
  computeCycleDatesForPeriod,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreateCreditCardRequestSchema,
  CreditCardBalanceAdjustmentInputSchema,
  CreditCardOpenCycleDatesInputSchema,
  DecayInstallmentPlanRequestSchema,
  deriveCreditCardStatementStatus,
  formatStatementPeriodLabel,
  PreexistingInstallmentInputSchema,
  recalculateCreditCardPaymentPlanPreview,
  RecordCreditCardPaymentRequestSchema,
  RecordCreditCardRefundRequestSchema,
  RefundInstallmentPlanRequestSchema,
  resolveCreditCardNextPaymentDue,
  resolveCreditCardOnboardingSchedule,
  resolvePeriodForDate,
  resolveTodayIso,
  roundCreditCardMoney,
  SetTransactionCycleOverrideRequestSchema,
  StatementBalanceAdjustmentInputSchema,
  UpdateCreditCardInstallmentPlanRequestSchema,
  UpdateCreditCardRequestSchema,
  UpsertCreditCardPaymentPlanRequestSchema,
  type CreditCardListItemDto,
  type CreditCardStatementSummaryDto,
  type PersistedStatementSnapshot,
  type RawCardInstallmentPlan,
} from '@sistema-contable/shared';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';

describe('credit-cards contracts & domain engine', () => {
  describe('date and period helpers', () => {
    it('resolves today ISO with and without timezone offset', () => {
      expect(resolveTodayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(resolveTodayIso(180)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('rounds, shifts, compares, clamps, and formats periods', () => {
      expect(roundCreditCardMoney(123.456, 2)).toBeCloseTo(123.46, 4);
      expect(roundCreditCardMoney(123.6, 0)).toBe(124);
      expect(addMonthsToPeriod('2026-12', 1)).toBe('2027-01');
      expect(addMonthsToPeriod('invalid', 1)).toBe('invalid');
      expect(comparePeriods('2026-01', '2026-02')).toBeLessThan(0);
      expect(formatStatementPeriodLabel('2026-03')).toBe('Marzo 2026');
      expect(formatStatementPeriodLabel('invalid')).toBe('invalid');
      expect(clampDayToMonth(2026, 2, 31)).toBe('2026-02-28');
      expect(computeCycleDatesForPeriod('2026-12', 20, 5)).toEqual({
        closingDate: '2026-12-20',
        dueDate: '2027-01-05',
      });
      expect(computeCycleDatesForPeriod('2026-05', 5, 20)).toEqual({
        closingDate: '2026-05-05',
        dueDate: '2026-05-20',
      });
      expect(computeCycleDatesForPeriod('invalid', 20, 5)).toEqual({
        closingDate: 'invalid-28',
        dueDate: 'invalid-28',
      });
    });
  });

  describe('Zod request schemas', () => {
    it('validates PreexistingInstallmentInputSchema refinements', () => {
      expect(
        PreexistingInstallmentInputSchema.safeParse({
          description: 'Notebook',
          startInstallmentNumber: 4,
          installmentsCount: 3,
          principalPerInstallment: 100,
        }).success,
      ).toBe(false);

      expect(
        PreexistingInstallmentInputSchema.safeParse({
          description: 'Notebook',
          startInstallmentNumber: 1,
          installmentsCount: 3,
        }).success,
      ).toBe(false);

      expect(
        PreexistingInstallmentInputSchema.safeParse({
          description: 'Notebook',
          startInstallmentNumber: 1,
          installmentsCount: 3,
          principalPerInstallment: 100,
        }).success,
      ).toBe(true);
    });

    it('validates CreateCreditCardRequestSchema schedule and counterpart rules', () => {
      expect(
        CreateCreditCardRequestSchema.safeParse({
          name: 'Visa',
          nextClosingDate: '2026-05-20',
        }).success,
      ).toBe(false);

      expect(
        CreateCreditCardRequestSchema.safeParse({
          name: 'Visa',
          nextClosingDate: '2026-05-01',
          nextDueDate: '2026-07-15',
        }).success,
      ).toBe(false);

      expect(
        CreateCreditCardRequestSchema.safeParse({
          name: 'Visa',
        }).success,
      ).toBe(false);

      expect(
        CreateCreditCardRequestSchema.safeParse({
          name: 'Visa',
          defaultClosingDay: 20,
          defaultDueDay: 5,
          openingMode: 'EXISTING',
          openingBalance: 1000,
          counterpartType: 'CASH_TRANSFER',
        }).success,
      ).toBe(false);

      expect(
        CreateCreditCardRequestSchema.safeParse({
          name: 'Visa',
          nextClosingDate: '2026-05-20',
          nextDueDate: '2026-06-05',
          openingMode: 'EXISTING',
          openingBalance: 1000,
          counterpartType: 'CAPITAL_ADJUSTMENT',
        }).success,
      ).toBe(true);
    });

    it('validates balance adjustments, open cycle dates, update, payment, refund, and plan schemas', () => {
      expect(
        CreditCardBalanceAdjustmentInputSchema.safeParse({
          targetTotalDebt: 500,
          counterpartType: 'CATEGORY',
        }).success,
      ).toBe(false);

      expect(
        CreditCardOpenCycleDatesInputSchema.safeParse({
          closingDate: '2026-05-20',
          dueDate: '2026-05-10',
        }).success,
      ).toBe(false);

      expect(UpdateCreditCardRequestSchema.safeParse({ name: 'Master' }).success).toBe(true);
      expect(
        RecordCreditCardPaymentRequestSchema.safeParse({
          cashAccountId: UUID_1,
          amount: 100,
          paidAt: '2026-05-10',
        }).success,
      ).toBe(true);
      expect(
        RecordCreditCardRefundRequestSchema.safeParse({
          counterpartAccountId: UUID_1,
          amount: 50,
          refundedAt: '2026-05-10',
          description: 'Reintegro',
        }).success,
      ).toBe(true);
      expect(
        SetTransactionCycleOverrideRequestSchema.safeParse({
          targetStatementPeriod: '2026-06',
        }).success,
      ).toBe(true);
      expect(
        ClosingChargeInputSchema.safeParse({
          concept: 'Mantenimiento',
          expenseAccountId: UUID_1,
          amount: 0,
        }).success,
      ).toBe(false);
      expect(
        StatementBalanceAdjustmentInputSchema.safeParse({
          bankTotal: 1000,
          counterpartType: 'CASH_TRANSFER',
        }).success,
      ).toBe(false);
      expect(
        CloseOrAdjustStatementRequestSchema.safeParse({
          closingDate: '2026-05-20',
          dueDate: '2026-05-19',
        }).success,
      ).toBe(false);
      expect(
        CloseOrAdjustStatementRequestSchema.safeParse({
          closingDate: '2026-05-20',
          dueDate: '2026-06-05',
          nextClosingDate: '2026-06-20',
          nextDueDate: '2026-06-10',
        }).success,
      ).toBe(false);
      expect(DecayInstallmentPlanRequestSchema.safeParse({ decayDate: '2026-05-15' }).success).toBe(
        true,
      );
      expect(
        RefundInstallmentPlanRequestSchema.safeParse({ refundDate: '2026-05-15' }).success,
      ).toBe(true);
      expect(UpsertCreditCardPaymentPlanRequestSchema.safeParse({}).success).toBe(true);
      expect(
        UpdateCreditCardInstallmentPlanRequestSchema.safeParse({
          pendingInstallments: [
            {
              installmentNumber: 1,
              targetStatementPeriod: '2026-06',
              principalAmount: 100,
            },
          ],
        }).success,
      ).toBe(true);
    });

    it('validates CreateCreditCardInstallmentPlanRequestSchema invariants', () => {
      expect(
        CreateCreditCardInstallmentPlanRequestSchema.safeParse({
          description: 'TV',
          purchaseDate: '2026-05-01',
          totalCapital: 1000,
          installmentsCount: 1,
          firstStatementPeriod: '2026-05',
          categoryAccountId: UUID_1,
        }).success,
      ).toBe(false);

      expect(
        CreateCreditCardInstallmentPlanRequestSchema.safeParse({
          description: 'TV',
          purchaseDate: '2026-05-01',
          totalCapital: 1000,
          startInstallmentNumber: 4,
          installmentsCount: 3,
          firstStatementPeriod: '2026-05',
          categoryAccountId: UUID_1,
        }).success,
      ).toBe(false);

      expect(
        CreateCreditCardInstallmentPlanRequestSchema.safeParse({
          description: 'TV',
          purchaseDate: '2026-05-01',
          totalCapital: 1000,
          installmentsCount: 3,
          firstStatementPeriod: '2026-05',
        }).success,
      ).toBe(false);

      expect(
        CreateCreditCardInstallmentPlanRequestSchema.safeParse({
          description: 'TV',
          purchaseDate: '2026-05-01',
          totalCapital: 1000,
          installmentsCount: 1,
          firstStatementPeriod: '2026-05',
          isPreexisting: true,
        }).success,
      ).toBe(true);
    });
  });

  describe('resolveCreditCardOnboardingSchedule', () => {
    it('handles explicit schedule branch A (unpaid closed statement)', () => {
      const res = resolveCreditCardOnboardingSchedule({
        todayIso: '2026-05-01',
        openingDate: '2026-05-01',
        openingBalance: 500,
        nextClosingDate: '2026-05-20',
        nextDueDate: '2026-05-05',
      });
      expect(res.shouldPersistClosedOpeningStatement).toBe(true);
      expect(res.openingStatementPeriod).toBe('2026-04');
      expect(res.openCyclePeriod).toBe('2026-05');
      expect(res.requiresOpeningCycleOverride).toBe(true);
    });

    it('handles explicit schedule branch B1 (closing passed with debt)', () => {
      const res = resolveCreditCardOnboardingSchedule({
        todayIso: '2026-05-25',
        openingDate: '2026-05-15',
        openingBalance: 500,
        nextClosingDate: '2026-05-20',
        nextDueDate: '2026-06-05',
      });
      expect(res.shouldPersistClosedOpeningStatement).toBe(true);
      expect(res.openingStatementPeriod).toBe('2026-05');
      expect(res.openCyclePeriod).toBe('2026-06');
    });

    it('handles explicit schedule branch B2 (cycle still open)', () => {
      const res = resolveCreditCardOnboardingSchedule({
        todayIso: '2026-05-10',
        openingDate: '2026-05-10',
        openingBalance: 0,
        nextClosingDate: '2026-05-20',
        nextDueDate: '2026-05-05',
      });
      expect(res.shouldPersistOpenStatementDates).toBe(true);
      expect(res.openCycleDueDate).toBe('2026-06-05');
    });

    it('handles legacy schedule branches', () => {
      const withClosedPrev = resolveCreditCardOnboardingSchedule({
        todayIso: '2026-05-01',
        openingDate: '2026-05-01',
        openingBalance: 1000,
        defaultClosingDay: 20,
        defaultDueDay: 5,
      });
      expect(withClosedPrev.shouldPersistClosedOpeningStatement).toBe(true);
      expect(withClosedPrev.openingStatementPeriod).toBe('2026-04');

      const withoutDebt = resolveCreditCardOnboardingSchedule({
        todayIso: '2026-05-25',
        openingDate: '2026-05-10',
        openingBalance: 0,
        defaultClosingDay: 20,
        defaultDueDay: 5,
      });
      expect(withoutDebt.shouldPersistClosedOpeningStatement).toBe(true);
      expect(withoutDebt.openCyclePeriod).toBe('2026-06');
    });
  });

  describe('buildCreditCardInstallmentSchedule', () => {
    const base = {
      installmentsCount: 3,
      firstStatementPeriod: '2026-05',
      defaultClosingDay: 20,
      defaultDueDay: 5,
      decimalPlaces: 2,
    };

    it('builds equal capital without interest and PMT without interest', () => {
      const eq = buildCreditCardInstallmentSchedule({
        ...base,
        baseInput: 'CAPITAL',
        capitalAmount: 100,
        hasInterest: false,
      });
      expect(eq.totalCapital).toBe(100);
      expect(eq.totalInterest).toBe(0);
      expect(eq.rows).toHaveLength(3);
      expect(eq.rows[2].principalAmount).toBeCloseTo(33.34, 4);

      const pmt = buildCreditCardInstallmentSchedule({
        ...base,
        baseInput: 'PMT',
        installmentAmount: 50,
        hasInterest: false,
      });
      expect(pmt.totalCapital).toBe(150);
      expect(pmt.impliedAnnualRate).toBe(0);
    });

    it('handles PMT with interest for CAPITAL, RATE, and ONLY_PMT modes', () => {
      const capAndPmt = buildCreditCardInstallmentSchedule({
        ...base,
        baseInput: 'PMT',
        installmentAmount: 400,
        capitalAmount: 1000,
        hasInterest: true,
        extraKnowledge: 'CAPITAL',
      });
      expect(capAndPmt.totalCapital).toBe(1000);
      expect(capAndPmt.totalInterest).toBeGreaterThan(0);
      expect(capAndPmt.impliedAnnualRate).toBeGreaterThan(0);

      const singleInst = buildCreditCardInstallmentSchedule({
        ...base,
        installmentsCount: 1,
        baseInput: 'PMT',
        installmentAmount: 1100,
        capitalAmount: 1000,
        hasInterest: true,
        extraKnowledge: 'CAPITAL',
      });
      expect(singleInst.rows[0].interestAmount).toBe(100);

      const withRate = buildCreditCardInstallmentSchedule({
        ...base,
        baseInput: 'PMT',
        installmentAmount: 350,
        annualRate: 24,
        hasInterest: true,
        extraKnowledge: 'RATE',
      });
      expect(withRate.totalInterest).toBeGreaterThan(0);
      expect(withRate.impliedAnnualRate).toBe(24);

      const onlyPmt = buildCreditCardInstallmentSchedule({
        ...base,
        baseInput: 'PMT',
        installmentAmount: 100,
        hasInterest: true,
        extraKnowledge: 'ONLY_PMT',
      });
      expect(onlyPmt.impliedAnnualRate).toBeNull();
    });

    it('handles CAPITAL with interest for RATE, zero RATE, and PMT modes', () => {
      const french = buildCreditCardInstallmentSchedule({
        ...base,
        baseInput: 'CAPITAL',
        capitalAmount: 1000,
        annualRate: 12,
        hasInterest: true,
        extraKnowledge: 'RATE',
      });
      expect(french.totalCapital).toBe(1000);
      expect(french.totalInterest).toBeGreaterThan(0);

      const zeroRate = buildCreditCardInstallmentSchedule({
        ...base,
        baseInput: 'CAPITAL',
        capitalAmount: 900,
        annualRate: 0,
        hasInterest: true,
        extraKnowledge: 'RATE',
      });
      expect(zeroRate.totalInterest).toBe(0);

      const lowPmt = buildCreditCardInstallmentSchedule({
        ...base,
        baseInput: 'CAPITAL',
        capitalAmount: 900,
        installmentAmount: 200,
        hasInterest: true,
        extraKnowledge: 'PMT',
      });
      expect(lowPmt.impliedAnnualRate).toBe(0);
    });
  });

  describe('cycle windows, statement chain, next payment due, KPIs, and payment plan', () => {
    const persistedSnapshot: PersistedStatementSnapshot = {
      id: 'st-1',
      statementPeriod: '2026-04',
      closingDate: '2026-04-20',
      dueDate: '2026-05-05',
      nextClosingDate: '2026-05-20',
      nextDueDate: '2026-06-05',
      minimumPayment: 100,
      closingCharges: [
        {
          id: 'ch-1',
          concept: 'Mantenimiento',
          expenseAccountId: UUID_2,
          expenseAccountName: 'Comisiones',
          amount: 25,
        },
      ],
      closingChargesTransactionId: 'tx-ch-1',
      balanceAdjustmentMeta: null,
      balanceAdjustmentTransactionId: 'tx-adj-1',
      balanceAdjustmentAmount: 5,
      closedAt: '2026-04-20T12:00:00.000Z',
      closedByCatchup: false,
      needsReview: false,
      lastClosedTotal: 530,
    };

    const installmentPlans: RawCardInstallmentPlan[] = [
      {
        id: 'plan-1',
        purchaseTransactionId: 'tx-p1',
        description: 'Celular',
        categoryAccountId: UUID_1,
        categoryAccountName: 'Electrónica',
        interestExpenseAccountId: UUID_2,
        interestExpenseAccountName: 'Intereses',
        purchaseDate: '2026-04-10',
        totalCapital: 600,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        withInterest: true,
        isPreexisting: false,
        status: 'ACTIVE',
        terminatedAtDate: null,
        terminatedStatementPeriod: null,
        acceleratedCapitalAmount: null,
        refundedBilledCapital: null,
        decayFeeTransactionId: null,
        refundTransactionId: null,
        canUndoTermination: false,
        createdAt: '2026-04-10T00:00:00.000Z',
        installments: [
          {
            id: 'inst-1',
            installmentNumber: 1,
            targetStatementPeriod: '2026-04',
            principalAmount: 200,
            interestAmount: 10,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'SCHEDULED',
          },
          {
            id: 'inst-2',
            installmentNumber: 2,
            targetStatementPeriod: '2026-05',
            principalAmount: 200,
            interestAmount: 8,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'SCHEDULED',
          },
          {
            id: 'inst-3',
            installmentNumber: 3,
            targetStatementPeriod: '2026-06',
            principalAmount: 200,
            interestAmount: 5,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'SCHEDULED',
          },
        ],
      },
      {
        id: 'plan-2',
        purchaseTransactionId: 'tx-p2',
        description: 'Decaído',
        categoryAccountId: UUID_1,
        categoryAccountName: 'Hogar',
        interestExpenseAccountId: null,
        interestExpenseAccountName: null,
        purchaseDate: '2026-04-05',
        totalCapital: 300,
        startInstallmentNumber: 1,
        installmentsCount: 3,
        withInterest: false,
        isPreexisting: false,
        status: 'DECAYED',
        terminatedAtDate: '2026-05-02',
        terminatedStatementPeriod: '2026-05',
        acceleratedCapitalAmount: 150,
        refundedBilledCapital: null,
        decayFeeTransactionId: 'tx-fee',
        decayFeeAmount: 10,
        decayFeeAccountId: UUID_2,
        decayFeeAccountName: 'Comisiones',
        refundTransactionId: null,
        canUndoTermination: true,
        createdAt: '2026-04-05T00:00:00.000Z',
        installments: [],
      },
      {
        id: 'plan-3',
        purchaseTransactionId: 'tx-p3',
        description: 'Anulado',
        categoryAccountId: UUID_1,
        categoryAccountName: 'Hogar',
        interestExpenseAccountId: null,
        interestExpenseAccountName: null,
        purchaseDate: '2026-04-06',
        totalCapital: 100,
        startInstallmentNumber: 1,
        installmentsCount: 2,
        withInterest: false,
        isPreexisting: false,
        status: 'REFUNDED',
        terminatedAtDate: '2026-05-03',
        terminatedStatementPeriod: '2026-05',
        acceleratedCapitalAmount: null,
        refundedBilledCapital: 50,
        decayFeeTransactionId: null,
        refundTransactionId: 'tx-ref',
        canUndoTermination: false,
        createdAt: '2026-04-06T00:00:00.000Z',
        installments: [],
      },
    ];

    it('builds windows, resolves dates, and computes statement chain with overrides and plans', () => {
      const windows = buildCreditCardCycleWindows({
        openingDate: '2026-04-01',
        defaultClosingDay: 20,
        defaultDueDay: 5,
        todayIso: '2026-05-10',
        persistedStatements: [persistedSnapshot],
        latestRequiredPeriod: '2026-06',
      });
      expect(windows.length).toBeGreaterThanOrEqual(3);
      expect(resolvePeriodForDate('2026-04-15', windows)).toBe('2026-04');
      expect(resolvePeriodForDate('2026-05-01', windows)).toBe('2026-05');
      expect(resolvePeriodForDate('2027-01-01', windows)).toBe(windows[windows.length - 1].period);
      expect(resolvePeriodForDate('2026-05-01', [])).toBe('2026-05');

      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-05-10',
          closingDate: '2026-04-20',
          closedAt: '2026-04-20',
          closedByCatchup: false,
          needsReview: true,
          hasActivityOrBalance: true,
        }),
      ).toBe('NEEDS_REVIEW');
      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-05-10',
          closingDate: '2026-04-20',
          closedAt: '2026-04-20',
          closedByCatchup: true,
          needsReview: false,
          hasActivityOrBalance: true,
        }),
      ).toBe('CLOSED_BY_CATCHUP');
      expect(
        deriveCreditCardStatementStatus({
          todayIso: '2026-05-10',
          closingDate: '2026-04-20',
          closedAt: null,
          closedByCatchup: false,
          needsReview: false,
          hasActivityOrBalance: false,
        }),
      ).toBe('INACTIVE');

      const chain = computeCreditCardStatementChain({
        windows,
        ledgerMovements: [
          {
            id: 'mv-1',
            transactionId: 'tx-open',
            kind: 'OPENING_BALANCE',
            date: '2026-04-01',
            description: 'Saldo inicial',
            counterpartAccountId: UUID_3,
            counterpartAccountName: 'Capital',
            amount: 300,
            touchesCash: false,
          },
          {
            id: 'mv-2',
            transactionId: 'tx-buy',
            kind: 'PURCHASE',
            date: '2026-04-12',
            description: 'Super',
            counterpartAccountId: UUID_1,
            counterpartAccountName: 'Alimentación',
            amount: 100,
            touchesCash: false,
          },
          {
            id: 'mv-3',
            transactionId: 'tx-pay',
            kind: 'PAYMENT',
            date: '2026-05-02',
            description: 'Pago parcial',
            counterpartAccountId: UUID_3,
            counterpartAccountName: 'Banco',
            amount: -200,
            touchesCash: true,
          },
          {
            id: 'mv-4',
            transactionId: 'tx-refund',
            kind: 'REFUND',
            date: '2026-05-03',
            description: 'Reintegro',
            counterpartAccountId: UUID_1,
            counterpartAccountName: 'Alimentación',
            amount: -20,
            touchesCash: false,
          },
          {
            id: 'mv-5',
            transactionId: 'tx-ba',
            kind: 'BALANCE_ADJUSTMENT',
            date: '2026-05-04',
            description: 'Ajuste',
            counterpartAccountId: UUID_3,
            counterpartAccountName: 'Capital',
            amount: 5,
            touchesCash: false,
          },
        ],
        installmentPlans,
        cycleOverrides: new Map([['tx-buy', '2026-05']]),
        todayIso: '2026-05-10',
        decimalPlaces: 2,
      });

      const apr = chain.cycleMap.get('2026-04')!;
      const may = chain.cycleMap.get('2026-05')!;
      expect(apr.deferredMovedOutAmount).toBe(100);
      expect(apr.financialCharges).toBe(35); // 25 closing charge + 10 interest
      expect(apr.balanceAdjustment).toBe(5);
      expect(apr.totalStatement).toBe(540);
      expect(may.paymentsRealized).toBe(-200);
      expect(may.refundsAndCredits).toBe(-70); // -20 refund + -50 plan refund

      const nextDue = computeCreditCardNextPaymentDue({
        cycles: chain.cycles,
        todayIso: '2026-05-10',
        decimalPlaces: 2,
        rateToBase: 1,
      });
      expect(nextDue?.period).toBe('2026-04');
      expect(nextDue?.amount).toBe(340);
      expect(nextDue?.isOverdue).toBe(true);
    });

    it('computes portfolio KPIs and next payment due fallbacks', () => {
      const activeStatement: CreditCardStatementSummaryDto = {
        id: 's1',
        period: '2026-05',
        label: 'Mayo 2026',
        closingDate: '2026-05-20',
        dueDate: '2026-06-05',
        nextClosingDate: null,
        nextDueDate: null,
        minimumPayment: 50,
        closedAt: null,
        closedByCatchup: false,
        needsReview: false,
        lastClosedTotal: null,
        derivedStatus: 'OPEN',
        previousClosingBalance: 0,
        paymentsRealized: 0,
        financedBalance: 0,
        purchasesAndInstallmentsGross: 400,
        refundsAndCredits: 0,
        netPurchasesAndInstallments: 400,
        financialCharges: 0,
        balanceAdjustment: 0,
        totalStatement: 400,
        futureInstallments: 0,
        totalDebt: 400,
        forecastPayable: 400,
        unpostedInstallmentInterest: 0,
        deferredMovedOutAmount: 0,
        closingCharges: [],
        closingChargesTransactionId: null,
        balanceAdjustmentTransactionId: null,
        balanceAdjustmentMeta: null,
        movementsCount: 1,
      };

      const card: CreditCardListItemDto = {
        id: 'c1',
        name: 'Visa',
        currencyId: UUID_1,
        currencyCode: 'USD',
        currencySymbol: '$',
        decimalPlaces: 2,
        rateToBase: 1,
        liabilityAccountId: UUID_2,
        liabilityAccountName: 'Visa Pasivo',
        defaultClosingDay: 20,
        defaultDueDay: 5,
        creditLimit: 1000,
        openingDate: '2026-01-01',
        openingTransactionId: null,
        status: 'ACTIVE',
        activePeriod: '2026-05',
        activeStatement,
        pendingCloseCount: 1,
        pendingClosePeriods: ['2026-04'],
        needsReviewCount: 0,
        totalDebt: 400,
        totalDebtBase: 400,
        availableCredit: 600,
        availableCreditBase: 600,
        utilizationPct: 40,
        futureInstallments: 0,
        futureInstallmentsBase: 0,
        activeInstallmentPlansCount: 0,
        canArchive: false,
        archiveBlockReason: 'debt',
        canDelete: false,
        deleteBlockReason: 'tx',
        createdAt: '2026-01-01T00:00:00.000Z',
      };

      expect(resolveCreditCardNextPaymentDue(card, '2026-05-10')?.amount).toBe(400);
      expect(
        resolveCreditCardNextPaymentDue(
          { ...card, activeStatement: { ...activeStatement, forecastPayable: 0 } },
          '2026-05-10',
          { fallbackToTotalDebt: true },
        )?.amount,
      ).toBe(400);

      const kpis = computeCreditCardsPortfolioKpis([card], 1, '2026-05-10');
      expect(kpis.totalDebtBase).toBe(400);
      expect(kpis.totalCreditLimitBase).toBe(1000);
      expect(kpis.utilizationPct).toBe(40);
      expect(kpis.nextDue?.creditCardId).toBe('c1');
      expect(kpis.archivedCardsCount).toBe(1);
    });

    it('computes 12-month rolling payment plan with warnings and credit carry', () => {
      const cycle0: CreditCardStatementSummaryDto = {
        id: 'c0',
        period: '2026-04',
        label: 'Abril 2026',
        closingDate: '2026-04-20',
        dueDate: '2026-05-05',
        nextClosingDate: '2026-05-20',
        nextDueDate: '2026-06-05',
        minimumPayment: 200,
        closedAt: '2026-04-20T00:00:00.000Z',
        closedByCatchup: false,
        needsReview: false,
        lastClosedTotal: 800,
        derivedStatus: 'CLOSED',
        previousClosingBalance: 0,
        paymentsRealized: 0,
        financedBalance: 0,
        purchasesAndInstallmentsGross: 800,
        refundsAndCredits: 0,
        netPurchasesAndInstallments: 800,
        financialCharges: 0,
        balanceAdjustment: 0,
        totalStatement: 800,
        futureInstallments: 400,
        totalDebt: 1200,
        forecastPayable: 800,
        unpostedInstallmentInterest: 0,
        deferredMovedOutAmount: 0,
        closingCharges: [],
        closingChargesTransactionId: null,
        balanceAdjustmentTransactionId: null,
        balanceAdjustmentMeta: null,
        movementsCount: 1,
      };

      const plan = computeCreditCardPaymentPlan({
        creditCardId: 'cc-1',
        creditCardName: 'Visa',
        currencyCode: 'USD',
        currencySymbol: '$',
        decimalPlaces: 2,
        rateToBase: 1,
        creditLimit: 900,
        defaultClosingDay: 20,
        defaultDueDay: 5,
        todayIso: '2026-05-01',
        monthsCount: 4,
        cycles: [cycle0],
        installmentPlans: installmentPlans.slice(0, 1),
        cashPayments: [
          { date: '2026-04-25', amount: 100 },
          { date: '2026-05-25', amount: 50 },
        ],
        calendarMonthNetPurchases: { '2026-05': 100 },
        persistedPlanItems: [
          { duePeriod: '2026-05', plannedUsage: 300, plannedPayment: 100 },
          { duePeriod: '2026-06', plannedUsage: 200, plannedPayment: null },
        ],
        q2BudgetOutflowBaseByPeriod: { '2026-05': 150 },
      });

      expect(plan.rows).toHaveLength(4);
      expect(plan.rows[0].paidAfterClosing).toBe(100);
      expect(plan.rows[0].effectivePlannedUsage).toBe(200);
      expect(plan.rows[0].endingFinanced).toBe(700);
      expect(plan.rows[0].warnings.some((w) => w.code === 'EXCEEDS_CREDIT_LIMIT')).toBe(true);
      expect(plan.rows[0].warnings.some((w) => w.code === 'BELOW_MINIMUM_PAYMENT')).toBe(true);
      expect(plan.rows[0].warnings.some((w) => w.code === 'USAGE_EXCEEDS_Q2_BUDGET')).toBe(true);
      expect(plan.summary.monthsWithFinancingCount).toBeGreaterThanOrEqual(1);
      expect(plan.summary.monthsExceedingLimitCount).toBeGreaterThanOrEqual(1);

      const prepaidPreview = recalculateCreditCardPaymentPlanPreview(plan, [
        { duePeriod: '2026-05', plannedUsage: 0, plannedPayment: 5000 },
      ]);
      expect(prepaidPreview.rows[0].statusLabel).toBe('PREPAID');
      expect(prepaidPreview.rows[0].endingCreditBalance).toBeGreaterThan(0);
      expect(prepaidPreview.warnings.some((w) => w.code === 'UNAPPLIED_CREDIT_BALANCE')).toBe(true);
      expect(prepaidPreview.summary.endingCreditBalanceNative).toBeGreaterThan(0);

      const withoutCascadeBase = recalculateCreditCardPaymentPlanPreview(
        { ...plan, cascadeBaseState: undefined },
        [],
      );
      expect(withoutCascadeBase.rows).toHaveLength(4);
    });

    it('builds actionable delete block reasons for all combinations', () => {
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 0,
          additionalMovementsCount: 0,
        }),
      ).toBeNull();
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: true,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 0,
          additionalMovementsCount: 0,
        }),
      ).toContain('extractos cerrados');
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: true,
          nonPreexistingPlansCount: 0,
          additionalMovementsCount: 0,
        }),
      ).toContain('extractos cerrados');
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 1,
          additionalMovementsCount: 0,
        }),
      ).toContain('Elimínala');
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 0,
          additionalMovementsCount: 1,
        }),
      ).toContain('Elimínalo');
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 2,
          additionalMovementsCount: 3,
        }),
      ).toBe(
        'Tiene 2 compras en cuotas y 3 movimientos registrados. Elimínalos primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.',
      );
      expect(
        buildCreditCardDeleteBlockReason({
          hasClosedStatements: false,
          postedPlanInterests: false,
          nonPreexistingPlansCount: 1,
          additionalMovementsCount: 1,
        }),
      ).toBe(
        'Tiene 1 compra en cuotas y 1 movimiento registrados. Elimínalos primero para poder eliminar la tarjeta, o archívala cuando su deuda sea 0.',
      );
    });
  });
});
