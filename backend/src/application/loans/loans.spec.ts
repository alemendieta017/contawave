import { BadRequestException, NotFoundException } from '@nestjs/common';
import {
  BudgetMatrixSectionKey,
  CashFlowDirection,
  getLatestDeletableLoanAllocation,
} from '@sistema-contable/shared';
import { DataSource } from 'typeorm';
import {
  addMonthsIsoDate,
  calculateFrenchAmortizationSchedule,
  calculateLoanDerived,
  calculateLoanInstallmentDerived,
  computeLoansKpis,
  getTodayIsoDate,
  roundMoney,
} from '../../domain/loans/loan-calculator';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { AccountPeriodBalanceEntity } from '../../infrastructure/database/entities/account-period-balance.entity';
import { BudgetEntity } from '../../infrastructure/database/entities/budget.entity';
import { BudgetItemEntity } from '../../infrastructure/database/entities/budget-item.entity';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { JournalEntryEntity } from '../../infrastructure/database/entities/journal-entry.entity';
import { LoanChargeColumnEntity } from '../../infrastructure/database/entities/loan-charge-column.entity';
import { LoanEntity } from '../../infrastructure/database/entities/loan.entity';
import { LoanInstallmentEntity } from '../../infrastructure/database/entities/loan-installment.entity';
import { LoanPaymentAllocationEntity } from '../../infrastructure/database/entities/loan-payment-allocation.entity';
import { PeriodEntity } from '../../infrastructure/database/entities/period.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import { GetBudgetControlUseCase } from '../budgets/get-budget-control.use-case';
import { CashFlowStatementForecastUseCase } from '../reports/cash-flow-statement.use-case';
import { IncomeStatementForecastUseCase } from '../reports/income-statement-forecast.use-case';
import { CreateLoanUseCase } from './create-loan.use-case';
import { DeleteLoanPaymentUseCase } from './delete-loan-payment.use-case';
import { DeleteLoanUseCase } from './delete-loan.use-case';
import { GetLoansUseCase } from './get-loans.use-case';
import { LoanCashFlowAdapter } from './loan-cash-flow.adapter';
import { PayLoanInstallmentUseCase } from './pay-loan-installment.use-case';
import { UpdateLoanPlanUseCase } from './update-loan-plan.use-case';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CUR_PYG_ID = '22222222-2222-4222-8222-222222222222';
const CUR_USD_ID = '33333333-3333-4333-8333-333333333333';
const ACC_BANK_ID = '44444444-4444-4444-8444-444444444444';
const ACC_CAPITAL_ID = '55555555-5555-4555-8555-555555555555';
const ACC_INTEREST_ID = '66666666-6666-4666-8666-666666666666';
const ACC_INSURANCE_ID = '77777777-7777-4777-8777-777777777777';
const ACC_INCOME_ID = '88888888-8888-4888-8888-888888888888';
const ACC_LIABILITY_ID = '99999999-9999-4999-8999-999999999999';
const LOAN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const COL_INT_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const COL_SEG_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const INST_1_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const INST_2_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const ALLOC_1_ID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
const TX_INIT_ID = '12121212-1212-4121-8121-121212121212';
const TX_PAY_ID = '34343434-3434-4343-8343-343434343434';

describe('Loans Bounded Context (Spec 02 & Spec 00)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('loan-calculator domain engine', () => {
    it('calculates French amortization with exact principal sum and decreasing interest', () => {
      const schedule = calculateFrenchAmortizationSchedule({
        principal: 12000000,
        annualRate: 13.5,
        count: 12,
        firstDueDate: '2026-12-01',
        decimalPlaces: 0,
      });

      expect(schedule).toHaveLength(12);
      const totalPrincipal = schedule.reduce((sum, r) => sum + r.principalAmount, 0);
      expect(totalPrincipal).toBe(12000000);
      expect(schedule[0].installmentNumber).toBe(1);
      expect(schedule[11].installmentNumber).toBe(12);
      expect(schedule[0].interestAmount).toBeGreaterThan(schedule[11].interestAmount);
      expect(schedule[0].principalAmount).toBeLessThan(schedule[11].principalAmount);
      expect(schedule.every((r) => r.principalAmount > 0)).toBe(true);
    });

    it('handles 0% annual rate with multi-decimal rounding and exact last installment adjustment', () => {
      const schedule = calculateFrenchAmortizationSchedule({
        principal: 100,
        annualRate: 0,
        count: 3,
        firstDueDate: '2026-01-31',
        startInstallmentNumber: 5,
        decimalPlaces: 2,
      });

      expect(schedule.map((r) => r.installmentNumber)).toEqual([5, 6, 7]);
      expect(schedule.map((r) => r.dueDate)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
      expect(schedule.map((r) => r.interestAmount)).toEqual([0, 0, 0]);
      expect(schedule.map((r) => r.principalAmount)).toEqual([33.33, 33.33, 33.34]);
      expect(
        roundMoney(
          schedule.reduce((s, r) => s + r.principalAmount, 0),
          2,
        ),
      ).toBe(100);
    });

    it('enforces capital-only status invariants and non-negative pending charges on mora overpayment', () => {
      const cols = [
        {
          id: COL_INT_ID,
          name: 'Interés',
          expenseAccountId: ACC_INTEREST_ID,
          isActive: true,
          sortOrder: 0,
        },
        {
          id: COL_SEG_ID,
          name: 'Seguros',
          expenseAccountId: ACC_INSURANCE_ID,
          isActive: true,
          sortOrder: 1,
        },
      ];

      // Charges-only payment leaves status PENDING (not PARTIAL or PAID)
      const chargesOnly = calculateLoanInstallmentDerived(
        {
          id: INST_1_ID,
          loanId: LOAN_ID,
          installmentNumber: 1,
          dueDate: '2026-12-15',
          principalAmount: 1000000,
          chargesJson: { [COL_INT_ID]: 135000, [COL_SEG_ID]: 25000 },
          allocations: [
            {
              id: ALLOC_1_ID,
              installmentId: INST_1_ID,
              transactionId: TX_PAY_ID,
              principalJournalEntryId: null,
              allocatedPrincipal: 0,
              allocatedChargesJson: { [COL_INT_ID]: 135000 },
              paidAt: '2026-12-01',
            },
          ],
        },
        cols,
        '2026-12-01',
      );

      expect(chargesOnly.status).toBe('PENDING');
      expect(chargesOnly.paidPrincipal).toBe(0);
      expect(chargesOnly.pendingPrincipal).toBe(1000000);
      expect(chargesOnly.pendingCharges[COL_INT_ID]).toBe(0);
      expect(chargesOnly.pendingCharges[COL_SEG_ID]).toBe(25000);

      // Partial principal + past due date => PARTIAL with isOverdue = true
      const partialOverdue = calculateLoanInstallmentDerived(
        {
          id: INST_1_ID,
          loanId: LOAN_ID,
          installmentNumber: 1,
          dueDate: '2026-11-10',
          principalAmount: 1000000,
          chargesJson: { [COL_INT_ID]: 100000 },
          allocations: [
            {
              id: ALLOC_1_ID,
              installmentId: INST_1_ID,
              transactionId: TX_PAY_ID,
              principalJournalEntryId: 'je-1',
              allocatedPrincipal: 400000,
              allocatedChargesJson: { [COL_INT_ID]: 150000 },
              paidAt: '2026-11-12',
            },
          ],
        },
        cols,
        '2026-11-20',
      );

      expect(partialOverdue.status).toBe('PARTIAL');
      expect(partialOverdue.isOverdue).toBe(true);
      expect(partialOverdue.paidPrincipal).toBe(400000);
      expect(partialOverdue.pendingPrincipal).toBe(600000);
      expect(partialOverdue.pendingCharges[COL_INT_ID]).toBe(0);

      // Full principal paid => PAID even when scheduled charge wasn't paid in full, and extraChargesJson adds to paidTotal
      const fullCapital = calculateLoanInstallmentDerived(
        {
          id: INST_2_ID,
          loanId: LOAN_ID,
          installmentNumber: 2,
          dueDate: '2026-11-01',
          principalAmount: 500000,
          chargesJson: { [COL_INT_ID]: 50000 },
          allocations: [
            {
              id: ALLOC_1_ID,
              installmentId: INST_2_ID,
              transactionId: TX_PAY_ID,
              principalJournalEntryId: 'je-2',
              allocatedPrincipal: 500000,
              allocatedChargesJson: {},
              extraChargesJson: [
                { label: 'Mora', expenseAccountId: ACC_INTEREST_ID, amount: 15000 },
              ],
              paidAt: '2026-11-01',
            },
          ],
        },
        cols,
        '2026-11-20',
      );

      expect(fullCapital.status).toBe('PAID');
      expect(fullCapital.isOverdue).toBe(false);
      expect(fullCapital.paidTotal).toBe(515000);
      expect(fullCapital.scheduledTotal).toBe(550000);
    });

    it('derives loan status and converts multi-currency portfolio KPIs to base', () => {
      const derivedSettled = calculateLoanDerived([
        {
          installmentNumber: 1,
          dueDate: '2026-11-10',
          paidPrincipal: 1000,
          pendingPrincipal: 0,
          paidTotal: 1100,
          pendingTotal: 0,
          status: 'PAID',
          isOverdue: false,
        },
      ]);
      expect(derivedSettled.status).toBe('SETTLED');
      expect(derivedSettled.progressPercent).toBe(100);

      const kpis = computeLoansKpis([
        {
          id: LOAN_ID,
          name: 'Préstamo USD',
          currencyId: CUR_USD_ID,
          currencyCode: 'USD',
          currencySymbol: 'u$s',
          decimalPlaces: 2,
          rateToBase: 7500,
          initialPrincipal: 1000,
          annualRate: 8,
          openingDate: '2026-10-01',
          startInstallmentNumber: 1,
          totalInstallmentsCount: 2,
          liabilityAccountId: ACC_LIABILITY_ID,
          liabilityAccountName: 'Préstamo USD',
          defaultPaymentAccountId: ACC_BANK_ID,
          defaultPaymentAccountName: 'Banco Itaú',
          initialTransactionId: TX_INIT_ID,
          status: 'ACTIVE',
          paidPrincipal: 0,
          pendingPrincipal: 1000,
          paidChargesTotal: 0,
          totalPaid: 0,
          progressPercent: 0,
          paidInstallmentsCount: 0,
          pendingInstallmentsCount: 1,
          nextDueDate: '2026-12-05',
          nextInstallmentNumber: 1,
          nextInstallmentPendingTotal: 520,
          isNextOverdue: false,
          activeMovementsCount: 0,
          capitalAdjustmentsCount: 0,
          deleteActionPreview: 'DELETE',
          chargeColumns: [],
          installments: [
            {
              id: INST_1_ID,
              loanId: LOAN_ID,
              installmentNumber: 1,
              dueDate: '2026-12-05',
              principalAmount: 500,
              charges: {},
              paidPrincipal: 0,
              pendingPrincipal: 500,
              paidCharges: {},
              pendingCharges: {},
              scheduledTotal: 520,
              paidTotal: 0,
              pendingTotal: 520,
              status: 'PENDING',
              isOverdue: false,
              allocations: [],
            },
          ],
          createdAt: '2026-10-01T00:00:00Z',
        },
      ]);

      expect(kpis.totalPendingPrincipalBase).toBe(7500000);
      expect(kpis.monthlyLoadBase).toBe(3900000);
      expect(kpis.activeLoansCount).toBe(1);
      expect(kpis.nextInstallment?.loanId).toBe(LOAN_ID);

      // Edge cases: non-finite rounding, date helpers, unknown charge columns, OVERDUE & SETTLED KPIs
      expect(roundMoney(Number.NaN)).toBe(0);
      expect(getTodayIsoDate(180)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(getTodayIsoDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(addMonthsIsoDate('not-a-date', 2)).toBe('not-a-date');

      const overdueUnknownCols = calculateLoanInstallmentDerived(
        {
          id: INST_1_ID,
          loanId: LOAN_ID,
          installmentNumber: 1,
          dueDate: '2026-01-01',
          principalAmount: 1000,
          chargesJson: { 'legacy-col': 50 },
          allocations: [
            {
              id: ALLOC_1_ID,
              installmentId: INST_1_ID,
              transactionId: TX_PAY_ID,
              principalJournalEntryId: null,
              allocatedPrincipal: 0,
              allocatedChargesJson: { 'legacy-col': 20, 'orphan-col': 10 },
              paidAt: '2026-01-02',
            },
          ],
        },
        [],
      );
      expect(overdueUnknownCols.status).toBe('OVERDUE');
      expect(overdueUnknownCols.pendingCharges['legacy-col']).toBe(30);
      expect(overdueUnknownCols.paidCharges['orphan-col']).toBe(10);

      const emptyDerived = calculateLoanDerived([]);
      expect(emptyDerived.status).toBe('SETTLED');
      expect(emptyDerived.progressPercent).toBe(0);

      const mixedKpis = computeLoansKpis([
        {
          id: 'loan-settled',
          status: 'SETTLED',
          rateToBase: 1,
          pendingPrincipal: 0,
          paidInstallmentsCount: 2,
          pendingInstallmentsCount: 0,
          installments: [],
        } as any,
        {
          id: 'loan-later',
          name: 'Later',
          status: 'ACTIVE',
          rateToBase: 1,
          pendingPrincipal: 100,
          paidInstallmentsCount: 0,
          pendingInstallmentsCount: 1,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
          installments: [
            {
              id: 'i-later',
              installmentNumber: 2,
              dueDate: '2026-12-10',
              pendingTotal: 100,
              status: 'PENDING',
              isOverdue: false,
            },
          ],
        } as any,
        {
          id: 'loan-earlier-same-day',
          name: 'Earlier',
          status: 'ACTIVE',
          rateToBase: 1,
          pendingPrincipal: 100,
          paidInstallmentsCount: 0,
          pendingInstallmentsCount: 1,
          currencyCode: 'PYG',
          currencySymbol: '₲',
          decimalPlaces: 0,
          installments: [
            {
              id: 'i-early',
              installmentNumber: 1,
              dueDate: '2026-12-10',
              pendingTotal: 100,
              status: 'PENDING',
              isOverdue: false,
            },
          ],
        } as any,
      ]);
      expect(mixedKpis.settledLoansCount).toBe(1);
      expect(mixedKpis.activeLoansCount).toBe(2);
      expect(mixedKpis.nextInstallment?.loanId).toBe('loan-earlier-same-day');
    });
  });

  describe('CreateLoanUseCase', () => {
    function buildCreateContext(overrides?: {
      currency?: Partial<CurrencyEntity>;
      existingLiability?: boolean;
    }) {
      const currency = {
        id: overrides?.currency?.id || CUR_PYG_ID,
        code: overrides?.currency?.code || 'PYG',
        decimalPlaces: overrides?.currency?.decimalPlaces ?? 0,
        rateToBase: overrides?.currency?.rateToBase ?? 1,
        isBase: overrides?.currency?.isBase ?? true,
      } as CurrencyEntity;

      const bankAcc = {
        id: ACC_BANK_ID,
        userId: USER_ID,
        name: 'Banco Itaú',
        type: 'ASSET',
        status: 'ACTIVE',
        isCashOrBank: true,
        isControlAccount: false,
      } as AccountEntity;

      const interestAcc = {
        id: ACC_INTEREST_ID,
        userId: USER_ID,
        name: 'Intereses y Cargos Financieros',
        type: 'EXPENSE',
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
      } as AccountEntity;

      const capitalAcc = {
        id: ACC_CAPITAL_ID,
        userId: USER_ID,
        name: 'Capital Inicial',
        type: 'EQUITY',
        status: 'ACTIVE',
        isCashOrBank: false,
        systemRole: 'CAPITAL',
      } as AccountEntity;

      let seq = 0;
      const em: any = {
        findOne: jest.fn(async (entity: any, opts: any) => {
          if (entity === CurrencyEntity) return currency;
          if (entity === AccountEntity) {
            if (opts?.where?.id === ACC_BANK_ID) return bankAcc;
            if (opts?.where?.id === ACC_INTEREST_ID) return interestAcc;
            return null;
          }
          return null;
        }),
        create: jest.fn((entity: any, data: any) => ({ ...data, __entity: entity.name })),
        save: jest.fn(async (entity: any, payload: any) => {
          if (Array.isArray(payload)) {
            return payload.map((item) => ({ ...item, id: `row-${++seq}` }));
          }
          if (entity === AccountEntity) return { ...payload, id: ACC_LIABILITY_ID };
          if (entity === LoanEntity) return { ...payload, id: LOAN_ID };
          if (entity === LoanChargeColumnEntity) return { ...payload, id: COL_INT_ID };
          return { ...payload, id: `id-${++seq}` };
        }),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
      };

      const systemAccountService = {
        resolveUniqueAccountName: jest
          .fn()
          .mockResolvedValue(
            overrides?.existingLiability ? 'Préstamo Personal (2)' : 'Préstamo Personal',
          ),
        getOrCreateSystemAccount: jest.fn().mockResolvedValue(capitalAcc),
        postDoubleEntry: jest
          .fn()
          .mockResolvedValue({ transaction: { id: TX_INIT_ID }, entries: [] }),
      } as unknown as SystemAccountService;

      const getLoansUseCase = {
        getById: jest.fn().mockResolvedValue({ id: LOAN_ID }),
      } as unknown as GetLoansUseCase;

      const dataSource = {
        transaction: jest.fn((_iso: any, cb: any) => cb(em)),
      } as unknown as DataSource;

      const userCurrencyService = {
        getUserBaseCurrency: jest.fn().mockResolvedValue(currency),
        getRateToBase: jest.fn().mockResolvedValue(Number(currency.rateToBase ?? 1)),
      } as any;

      return {
        useCase: new CreateLoanUseCase(
          dataSource,
          systemAccountService,
          getLoansUseCase,
          userCurrencyService,
        ),
        em,
        systemAccountService,
      };
    }

    it('creates NEW loan crediting dedicated LOAN liability, debiting bank, and converts FX to base', async () => {
      const { useCase, em, systemAccountService } = buildCreateContext({
        currency: {
          id: CUR_USD_ID,
          code: 'USD',
          decimalPlaces: 2,
          rateToBase: 7500,
          isBase: false,
        },
        existingLiability: true,
      });

      await useCase.execute(USER_ID, {
        name: 'Préstamo Personal',
        currencyId: CUR_USD_ID,
        openingMode: 'NEW',
        openingDate: '2026-11-15',
        disbursementAccountId: ACC_BANK_ID,
        defaultPaymentAccountId: ACC_BANK_ID,
        annualRate: 9,
        startInstallmentNumber: 1,
        chargeColumns: [
          {
            clientKey: 'interest',
            name: 'Interés',
            expenseAccountId: ACC_INTEREST_ID,
            isActive: true,
            sortOrder: 0,
          },
        ],
        installments: [
          {
            installmentNumber: 1,
            dueDate: '2026-12-15',
            principalAmount: 500,
            charges: { interest: 10 },
          },
          {
            installmentNumber: 2,
            dueDate: '2027-01-15',
            principalAmount: 500,
            charges: { interest: 5 },
          },
        ],
      });

      expect(em.save).toHaveBeenCalledWith(
        AccountEntity,
        expect.objectContaining({
          name: 'Préstamo Personal (2)',
          type: 'LIABILITY',
          controlType: 'LOAN',
          isControlAccount: true,
        }),
      );
      expect(systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
        em,
        USER_ID,
        expect.objectContaining({
          accountingDate: '2026-11-15',
          debitAccountId: ACC_BANK_ID,
          creditAccountId: ACC_LIABILITY_ID,
          amountBase: 7500000,
          originModule: 'LOAN',
        }),
      );
      expect(em.update).toHaveBeenCalledWith(
        TransactionEntity,
        { id: TX_INIT_ID },
        { originEntityId: LOAN_ID },
      );
    });

    it('creates ONGOING loan against CAPITAL system account without bank disbursement', async () => {
      const { useCase, em, systemAccountService } = buildCreateContext();

      await useCase.execute(USER_ID, {
        name: 'Préstamo Auto Itaú',
        openingMode: 'ONGOING',
        openingDate: '2026-11-01',
        disbursementAccountId: null,
        defaultPaymentAccountId: ACC_BANK_ID,
        annualRate: 13.5,
        startInstallmentNumber: 7,
        totalInstallmentsCount: 24,
        chargeColumns: [
          {
            clientKey: 'interest',
            name: 'Interés',
            expenseAccountId: ACC_INTEREST_ID,
            isActive: true,
            sortOrder: 0,
          },
        ],
        installments: [
          {
            installmentNumber: 7,
            dueDate: '2026-12-05',
            principalAmount: 2000000,
            charges: { interest: 150000 },
          },
        ],
      });

      expect(systemAccountService.getOrCreateSystemAccount).toHaveBeenCalledWith(
        em,
        USER_ID,
        'CAPITAL',
      );
      expect(systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
        em,
        USER_ID,
        expect.objectContaining({
          debitAccountId: ACC_CAPITAL_ID,
          creditAccountId: ACC_LIABILITY_ID,
          amountBase: 2000000,
        }),
      );
    });
  });

  describe('PayLoanInstallmentUseCase & DeleteLoanPaymentUseCase (FIFO, Extra Charges, Settle & Clean Delete)', () => {
    function buildPayContext(
      instOverrides?: Partial<LoanInstallmentEntity>,
      allInstsOverride?: LoanInstallmentEntity[],
    ) {
      const loan = {
        id: LOAN_ID,
        userId: USER_ID,
        name: 'Préstamo Personal',
        status: 'ACTIVE',
        liabilityAccountId: ACC_LIABILITY_ID,
        currency: { id: CUR_PYG_ID, rateToBase: 1, decimalPlaces: 0 } as CurrencyEntity,
        chargeColumns: [
          { id: COL_INT_ID, name: 'Interés', expenseAccountId: ACC_INTEREST_ID, isActive: true },
        ],
      } as unknown as LoanEntity;

      const installment = {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-12-05',
        principalAmount: 1000000,
        chargesJson: { [COL_INT_ID]: 120000 },
        allocations: [],
        loan,
        ...instOverrides,
      } as unknown as LoanInstallmentEntity;

      const bankAcc = {
        id: ACC_BANK_ID,
        userId: USER_ID,
        name: 'Banco Itaú',
        type: 'ASSET',
        status: 'ACTIVE',
        isCashOrBank: true,
        isControlAccount: false,
      } as AccountEntity;

      const interestAcc = {
        id: ACC_INTEREST_ID,
        userId: USER_ID,
        name: 'Intereses y Cargos Financieros',
        type: 'EXPENSE',
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
      } as AccountEntity;

      const capitalAcc = {
        id: ACC_CAPITAL_ID,
        userId: USER_ID,
        name: 'Capital',
        type: 'EQUITY',
        status: 'ACTIVE',
        isCashOrBank: false,
        systemRole: 'CAPITAL',
      } as AccountEntity;

      const scheduleList = allInstsOverride || [installment];

      const em: any = {
        findOne: jest.fn(async (entity: any, opts?: any) => {
          if (entity === LoanInstallmentEntity) return installment;
          if (entity === AccountEntity) {
            if (opts?.where?.id === ACC_INTEREST_ID) return interestAcc;
            if (opts?.where?.id === ACC_BANK_ID || !opts?.where?.id) return bankAcc;
            return null;
          }
          return null;
        }),
        find: jest.fn(async () => scheduleList),
        create: jest.fn((_e: any, data: any) => ({ ...data })),
        save: jest.fn(async (_e: any, data: any) => ({ id: data.id || ALLOC_1_ID, ...data })),
      };

      const systemAccountService = {
        getOrCreateSystemAccount: jest.fn().mockResolvedValue(capitalAcc),
        postMultiEntry: jest.fn(async (_em: any, _u: string, params: any) => ({
          transaction: { id: TX_PAY_ID },
          entries: params.entries.map((entry: any, i: number) => ({
            id: `je-${i + 1}`,
            ...entry,
          })),
        })),
      } as unknown as SystemAccountService;

      const getLoansUseCase = {
        getById: jest.fn().mockResolvedValue({ id: LOAN_ID }),
      } as unknown as GetLoansUseCase;

      const dataSource = {
        transaction: jest.fn((_iso: any, cb: any) => cb(em)),
      } as unknown as DataSource;

      const userCurrencyService = {
        getRateToBase: jest.fn().mockResolvedValue(1),
      } as any;

      return {
        useCase: new PayLoanInstallmentUseCase(
          dataSource,
          systemAccountService,
          getLoansUseCase,
          userCurrencyService,
        ),
        em,
        loan,
        installment,
        systemAccountService,
      };
    }

    it('emits balanced multi-entry with one-off extraCharges and marks loan SETTLED on full principal settlement', async () => {
      const { useCase, em, systemAccountService } = buildPayContext();

      await useCase.execute(USER_ID, INST_1_ID, {
        paymentAccountId: ACC_BANK_ID,
        paidAt: '2026-12-05',
        allocatedPrincipal: 1000000,
        allocatedCharges: { [COL_INT_ID]: 140000 }, // mora > scheduled 120000 allowed
        extraCharges: [
          {
            label: 'Comisión por gestión',
            expenseAccountId: ACC_INTEREST_ID,
            amount: 25000,
          },
        ],
      });

      expect(systemAccountService.postMultiEntry).toHaveBeenCalledWith(
        em,
        USER_ID,
        expect.objectContaining({
          entries: [
            { accountId: ACC_LIABILITY_ID, entryType: 'DEBIT', amountBase: 1000000 },
            { accountId: ACC_INTEREST_ID, entryType: 'DEBIT', amountBase: 140000 },
            { accountId: ACC_INTEREST_ID, entryType: 'DEBIT', amountBase: 25000 },
            { accountId: ACC_BANK_ID, entryType: 'CREDIT', amountBase: 1165000 },
          ],
          originModule: 'LOAN',
          originEntityId: LOAN_ID,
        }),
      );
      expect(em.save).toHaveBeenCalledWith(
        LoanPaymentAllocationEntity,
        expect.objectContaining({
          principalJournalEntryId: 'je-1',
          allocatedPrincipal: 1000000,
          extraChargesJson: [
            {
              label: 'Comisión por gestión',
              expenseAccountId: ACC_INTEREST_ID,
              amount: 25000,
            },
          ],
        }),
      );
      expect(em.save).toHaveBeenCalledWith(
        LoanEntity,
        expect.objectContaining({ status: 'SETTLED' }),
      );
    });

    it('enforces strict FIFO: rejects paying future installment #2 while #1 is pending', async () => {
      const inst1 = {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 60000 },
        allocations: [],
      } as unknown as LoanInstallmentEntity;
      const inst2 = {
        id: INST_2_ID,
        loanId: LOAN_ID,
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 50000 },
        allocations: [],
      } as unknown as LoanInstallmentEntity;

      const { useCase } = buildPayContext(
        { id: INST_2_ID, installmentNumber: 2, dueDate: '2026-12-05', principalAmount: 500000 },
        [inst1, inst2],
      );

      await expect(
        useCase.execute(USER_ID, INST_2_ID, {
          paymentAccountId: ACC_BANK_ID,
          paidAt: '2026-11-05',
          allocatedPrincipal: 500000,
          allocatedCharges: { [COL_INT_ID]: 50000 },
        }),
      ).rejects.toThrow(/próxima cuota exigible \(#1\)/i);
    });

    it('rejects paying more than pendingPrincipal (guiding to Adelantar / Cancelar) without mutating installments or CAPITAL', async () => {
      const inst1 = {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 60000 },
        allocations: [],
      } as unknown as LoanInstallmentEntity;
      const inst2 = {
        id: INST_2_ID,
        loanId: LOAN_ID,
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 50000 },
        allocations: [],
      } as unknown as LoanInstallmentEntity;

      const { useCase, em, systemAccountService } = buildPayContext(
        { id: INST_1_ID, installmentNumber: 1, dueDate: '2026-11-05', principalAmount: 500000 },
        [inst1, inst2],
      );

      let caughtError: unknown;
      try {
        await useCase.execute(USER_ID, INST_1_ID, {
          paymentAccountId: ACC_BANK_ID,
          paidAt: '2026-11-05',
          allocatedPrincipal: 550000,
          allocatedCharges: { [COL_INT_ID]: 60000 },
        });
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeInstanceOf(BadRequestException);
      expect((caughtError as Error).message).toMatch(/Adelantar \/ Cancelar/i);

      expect(inst1.principalAmount).toBe(500000);
      expect(inst2.principalAmount).toBe(500000);
      expect(em.save).not.toHaveBeenCalledWith(LoanInstallmentEntity, expect.anything());
      expect(systemAccountService.getOrCreateSystemAccount).not.toHaveBeenCalled();
    });

    it('records partial payment deterministically without mutating principalAmount or touching CAPITAL', async () => {
      const inst1 = {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 60000 },
        allocations: [],
      } as unknown as LoanInstallmentEntity;
      const inst2 = {
        id: INST_2_ID,
        loanId: LOAN_ID,
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 50000 },
        allocations: [],
      } as unknown as LoanInstallmentEntity;

      const { useCase, em, loan, systemAccountService } = buildPayContext(
        { id: INST_1_ID, installmentNumber: 1, dueDate: '2026-11-05', principalAmount: 500000 },
        [inst1, inst2],
      );

      await useCase.execute(USER_ID, INST_1_ID, {
        paymentAccountId: ACC_BANK_ID,
        paidAt: '2026-11-05',
        allocatedPrincipal: 495000,
        allocatedCharges: { [COL_INT_ID]: 65000 },
      });

      expect(inst1.principalAmount).toBe(500000);
      expect(inst2.principalAmount).toBe(500000);
      expect(em.save).not.toHaveBeenCalledWith(LoanInstallmentEntity, expect.anything());
      expect(em.save).not.toHaveBeenCalledWith(
        LoanEntity,
        expect.objectContaining({ status: 'SETTLED' }),
      );
      expect(loan.status).toBe('ACTIVE');
      expect(systemAccountService.getOrCreateSystemAccount).not.toHaveBeenCalled();
      expect(em.save).toHaveBeenCalledWith(
        LoanPaymentAllocationEntity,
        expect.objectContaining({
          allocatedPrincipal: 495000,
          principalAdjustmentsJson: [],
        }),
      );

      const savedAllocationCall = em.save.mock.calls.find(
        ([entity]: [unknown]) => entity === LoanPaymentAllocationEntity,
      );
      const savedAllocation = savedAllocationCall?.[1] as LoanPaymentAllocationEntity;
      const derivedAfterPartial = calculateLoanInstallmentDerived(
        { ...inst1, allocations: [savedAllocation] },
        loan.chargeColumns,
      );
      expect(derivedAfterPartial.status).toBe('PARTIAL');
      expect(derivedAfterPartial.pendingPrincipal).toBe(5000);

      expect(systemAccountService.postMultiEntry).toHaveBeenCalledWith(
        em,
        USER_ID,
        expect.objectContaining({
          entries: [
            { accountId: ACC_LIABILITY_ID, entryType: 'DEBIT', amountBase: 495000 },
            { accountId: ACC_INTEREST_ID, entryType: 'DEBIT', amountBase: 65000 },
            { accountId: ACC_BANK_ID, entryType: 'CREDIT', amountBase: 560000 },
          ],
        }),
      );
    });

    it('allows charges-only payment with principalJournalEntryId = null and rejects principal overpayment', async () => {
      const { useCase, em } = buildPayContext();

      await useCase.execute(USER_ID, INST_1_ID, {
        paymentAccountId: ACC_BANK_ID,
        paidAt: '2026-12-05',
        allocatedPrincipal: 0,
        allocatedCharges: { [COL_INT_ID]: 120000 },
      });

      expect(em.save).toHaveBeenCalledWith(
        LoanPaymentAllocationEntity,
        expect.objectContaining({
          principalJournalEntryId: null,
          allocatedPrincipal: 0,
        }),
      );

      await expect(
        useCase.execute(USER_ID, INST_1_ID, {
          paymentAccountId: ACC_BANK_ID,
          paidAt: '2026-12-05',
          allocatedPrincipal: 1000001,
          allocatedCharges: {},
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('deletes payment cleanly without contra-entries, restores principal adjustments, and flips SETTLED -> ACTIVE', async () => {
      const loan = {
        id: LOAN_ID,
        userId: USER_ID,
        status: 'SETTLED',
        currency: { decimalPlaces: 0 },
        chargeColumns: [],
      } as unknown as LoanEntity;

      const allocation = {
        id: ALLOC_1_ID,
        installmentId: INST_1_ID,
        transactionId: TX_PAY_ID,
        allocatedPrincipal: 495000,
        principalAdjustmentsJson: [
          { installmentId: INST_1_ID, deltaPrincipal: -5000 },
          { installmentId: INST_2_ID, deltaPrincipal: 5000 },
        ],
        installment: { id: INST_1_ID, loan },
      } as unknown as LoanPaymentAllocationEntity;

      const inst1 = {
        id: INST_1_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 495000,
        chargesJson: {},
        allocations: [allocation],
      };
      const inst2 = {
        id: INST_2_ID,
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 505000,
        chargesJson: {},
        allocations: [],
      };

      const em: any = {
        findOne: jest.fn(async (entity: any) => {
          if (entity === LoanPaymentAllocationEntity) return allocation;
          return null;
        }),
        find: jest.fn(async () => [inst1, inst2]),
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
        save: jest.fn(async (_e: any, data: any) => data),
      };

      const systemAccountService = {
        deleteTransactionWithBalances: jest.fn().mockResolvedValue(undefined),
      } as unknown as SystemAccountService;

      const getLoansUseCase = {
        getById: jest.fn().mockResolvedValue({ id: LOAN_ID, status: 'ACTIVE' }),
      } as unknown as GetLoansUseCase;

      const dataSource = {
        transaction: jest.fn((_iso: any, cb: any) => cb(em)),
      } as unknown as DataSource;

      const useCase = new DeleteLoanPaymentUseCase(
        dataSource,
        systemAccountService,
        getLoansUseCase,
      );

      await useCase.execute(USER_ID, ALLOC_1_ID);

      expect(em.findOne).toHaveBeenCalledTimes(1);
      expect(em.findOne).toHaveBeenCalledWith(LoanPaymentAllocationEntity, {
        where: { id: ALLOC_1_ID },
        relations: [
          'installment',
          'installment.loan',
          'installment.loan.currency',
          'installment.loan.chargeColumns',
        ],
      });
      expect(inst1.principalAmount).toBe(500000);
      expect(inst2.principalAmount).toBe(500000);
      expect(em.delete).toHaveBeenCalledWith(LoanPaymentAllocationEntity, { id: ALLOC_1_ID });
      expect(systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
        em,
        USER_ID,
        TX_PAY_ID,
      );
      expect(em.save).toHaveBeenCalledWith(
        LoanEntity,
        expect.objectContaining({ status: 'ACTIVE' }),
      );
    });

    it('enforces strict LIFO across installments and intra-installment, and deletes cleanly in reverse order', async () => {
      const ALLOC_2_ID = '13131313-1313-4131-8131-131313131313';
      const ALLOC_3_ID = '14141414-1414-4141-8141-141414141414';
      const TX_2_ID = '23232323-2323-4232-8232-232323232323';
      const TX_3_ID = '24242424-2424-4242-8242-242424242424';

      const loan = {
        id: LOAN_ID,
        userId: USER_ID,
        status: 'ACTIVE',
        currency: { decimalPlaces: 0 },
        chargeColumns: [],
      } as unknown as LoanEntity;

      const alloc1 = {
        id: ALLOC_1_ID,
        installmentId: INST_1_ID,
        transactionId: TX_PAY_ID,
        allocatedPrincipal: 500000,
        principalAdjustmentsJson: [],
        paidAt: '2026-11-05',
        createdAt: new Date('2026-11-05T10:00:00Z'),
        installment: { id: INST_1_ID, loan },
      } as unknown as LoanPaymentAllocationEntity;

      const alloc2Old = {
        id: ALLOC_2_ID,
        installmentId: INST_2_ID,
        transactionId: TX_2_ID,
        allocatedPrincipal: 200000,
        principalAdjustmentsJson: [],
        paidAt: '2026-12-01',
        createdAt: new Date('2026-12-01T10:00:00Z'),
        installment: { id: INST_2_ID, loan },
      } as unknown as LoanPaymentAllocationEntity;

      const alloc2New = {
        id: ALLOC_3_ID,
        installmentId: INST_2_ID,
        transactionId: TX_3_ID,
        allocatedPrincipal: 300000,
        principalAdjustmentsJson: [],
        paidAt: '2026-12-05',
        createdAt: new Date('2026-12-05T10:00:00Z'),
        installment: { id: INST_2_ID, loan },
      } as unknown as LoanPaymentAllocationEntity;

      const inst1 = {
        id: INST_1_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 500000,
        chargesJson: {},
        allocations: [alloc1],
      };
      const inst2 = {
        id: INST_2_ID,
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 500000,
        chargesJson: {},
        allocations: [alloc2Old, alloc2New],
      };

      const allocMap = new Map<string, LoanPaymentAllocationEntity>([
        [ALLOC_1_ID, alloc1],
        [ALLOC_2_ID, alloc2Old],
        [ALLOC_3_ID, alloc2New],
      ]);

      interface MockDeleteEm {
        findOne: jest.Mock;
        find: jest.Mock;
        delete: jest.Mock;
        save: jest.Mock;
      }

      const em: MockDeleteEm = {
        findOne: jest.fn(async (entity: unknown, opts: { where?: { id?: string } }) => {
          if (entity === LoanPaymentAllocationEntity) {
            return allocMap.get(opts?.where?.id || '') ?? null;
          }
          return null;
        }),
        find: jest.fn(async () => [inst1, inst2]),
        delete: jest.fn(async (_entity: unknown, criteria: { id: string }) => {
          if (criteria.id === ALLOC_3_ID) {
            inst2.allocations = inst2.allocations.filter((a) => a.id !== ALLOC_3_ID);
          } else if (criteria.id === ALLOC_2_ID) {
            inst2.allocations = inst2.allocations.filter((a) => a.id !== ALLOC_2_ID);
          } else if (criteria.id === ALLOC_1_ID) {
            inst1.allocations = inst1.allocations.filter((a) => a.id !== ALLOC_1_ID);
          }
          return { affected: 1 };
        }),
        save: jest.fn(async (_e: unknown, data: unknown) => data),
      };

      const systemAccountService = {
        deleteTransactionWithBalances: jest.fn().mockResolvedValue(undefined),
      } as unknown as SystemAccountService;

      const getLoansUseCase = {
        getById: jest.fn().mockResolvedValue({ id: LOAN_ID, status: 'ACTIVE' }),
      } as unknown as GetLoansUseCase;

      const dataSource = {
        transaction: jest.fn((_iso: unknown, cb: (manager: MockDeleteEm) => Promise<unknown>) =>
          cb(em),
        ),
      } as unknown as DataSource;

      const useCase = new DeleteLoanPaymentUseCase(
        dataSource,
        systemAccountService,
        getLoansUseCase,
      );

      // 1. Reject deleting #1 when #2 has allocations
      await expect(useCase.execute(USER_ID, ALLOC_1_ID)).rejects.toThrow(
        /Solo podés eliminar el pago más reciente del préstamo \(cuota #2\)/i,
      );

      // 2. Reject deleting older partial allocation alloc2Old when alloc2New exists on #2
      await expect(useCase.execute(USER_ID, ALLOC_2_ID)).rejects.toThrow(
        /Solo podés eliminar el pago más reciente del préstamo \(cuota #2\)/i,
      );
      expect(em.delete).not.toHaveBeenCalled();

      // 3. Delete in strict LIFO order: alloc2New -> alloc2Old -> alloc1
      await useCase.execute(USER_ID, ALLOC_3_ID);
      expect(systemAccountService.deleteTransactionWithBalances).toHaveBeenLastCalledWith(
        em,
        USER_ID,
        TX_3_ID,
      );

      await useCase.execute(USER_ID, ALLOC_2_ID);
      expect(systemAccountService.deleteTransactionWithBalances).toHaveBeenLastCalledWith(
        em,
        USER_ID,
        TX_2_ID,
      );

      await useCase.execute(USER_ID, ALLOC_1_ID);
      expect(systemAccountService.deleteTransactionWithBalances).toHaveBeenLastCalledWith(
        em,
        USER_ID,
        TX_PAY_ID,
      );
      expect(em.delete).toHaveBeenCalledTimes(3);
    });

    it('fails closed when getLatestDeletableLoanAllocation returns null', async () => {
      const loan = {
        id: LOAN_ID,
        userId: USER_ID,
        status: 'ACTIVE',
        currency: { decimalPlaces: 0 },
        chargeColumns: [],
      } as unknown as LoanEntity;

      const allocation = {
        id: ALLOC_1_ID,
        installmentId: INST_1_ID,
        transactionId: TX_PAY_ID,
        allocatedPrincipal: 500000,
        principalAdjustmentsJson: [],
        paidAt: '2026-11-05',
        createdAt: new Date('2026-11-05T10:00:00Z'),
        installment: { id: INST_1_ID, loan },
      } as unknown as LoanPaymentAllocationEntity;

      interface MockFailClosedEm {
        findOne: jest.Mock;
        find: jest.Mock;
        delete: jest.Mock;
        save: jest.Mock;
      }

      const emFailClosed: MockFailClosedEm = {
        findOne: jest.fn(async () => allocation),
        find: jest.fn(async () => []),
        delete: jest.fn(),
        save: jest.fn(),
      };

      const systemAccountService = {
        deleteTransactionWithBalances: jest.fn(),
      } as unknown as SystemAccountService;

      const getLoansUseCase = {
        getById: jest.fn(),
      } as unknown as GetLoansUseCase;

      const useCase = new DeleteLoanPaymentUseCase(
        {
          transaction: jest.fn(
            (_iso: unknown, cb: (manager: MockFailClosedEm) => Promise<unknown>) =>
              cb(emFailClosed),
          ),
        } as unknown as DataSource,
        systemAccountService,
        getLoansUseCase,
      );

      await expect(useCase.execute(USER_ID, ALLOC_1_ID)).rejects.toThrow(BadRequestException);
      expect(emFailClosed.delete).not.toHaveBeenCalled();
      expect(systemAccountService.deleteTransactionWithBalances).not.toHaveBeenCalled();
    });

    it('rejects deleting legacy allocation with principalAdjustmentsJson if affected installments cannot be restored intact', async () => {
      const loan = {
        id: LOAN_ID,
        userId: USER_ID,
        status: 'ACTIVE',
        currency: { decimalPlaces: 0 },
        chargeColumns: [],
      } as unknown as LoanEntity;

      const allocation = {
        id: ALLOC_1_ID,
        installmentId: INST_1_ID,
        transactionId: TX_PAY_ID,
        allocatedPrincipal: 495000,
        principalAdjustmentsJson: [
          { installmentId: INST_1_ID, deltaPrincipal: -5000 },
          { installmentId: INST_2_ID, deltaPrincipal: 5000 },
        ],
        paidAt: '2026-11-05',
        createdAt: new Date('2026-11-05T10:00:00Z'),
        installment: { id: INST_1_ID, loan },
      } as unknown as LoanPaymentAllocationEntity;

      const inst1 = {
        id: INST_1_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 495000,
        chargesJson: {},
        allocations: [allocation],
      };

      interface MockLegacyEm {
        findOne: jest.Mock;
        find: jest.Mock;
        delete: jest.Mock;
        save: jest.Mock;
      }

      const emMissing: MockLegacyEm = {
        findOne: jest.fn(async () => allocation),
        find: jest.fn(async () => [inst1]), // inst2 is missing (!allExist)
        delete: jest.fn(),
        save: jest.fn(),
      };

      const systemAccountService = {
        deleteTransactionWithBalances: jest.fn(),
      } as unknown as SystemAccountService;

      const getLoansUseCase = {
        getById: jest.fn(),
      } as unknown as GetLoansUseCase;

      const useCaseMissing = new DeleteLoanPaymentUseCase(
        {
          transaction: jest.fn((_iso: unknown, cb: (manager: MockLegacyEm) => Promise<unknown>) =>
            cb(emMissing),
          ),
        } as unknown as DataSource,
        systemAccountService,
        getLoansUseCase,
      );

      await expect(useCaseMissing.execute(USER_ID, ALLOC_1_ID)).rejects.toThrow(
        BadRequestException,
      );
      expect(emMissing.delete).not.toHaveBeenCalled();
      expect(systemAccountService.deleteTransactionWithBalances).not.toHaveBeenCalled();

      // Case 2: !canRestoreAll (inst2 principal was reduced below 5000 so subtracting +5000 drops below minUnit)
      const inst2Reduced = {
        id: INST_2_ID,
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 3000,
        chargesJson: {},
        allocations: [],
      };
      const emCantRestore: MockLegacyEm = {
        findOne: jest.fn(async () => allocation),
        find: jest.fn(async () => [inst1, inst2Reduced]),
        delete: jest.fn(),
        save: jest.fn(),
      };

      const useCaseCantRestore = new DeleteLoanPaymentUseCase(
        {
          transaction: jest.fn((_iso: unknown, cb: (manager: MockLegacyEm) => Promise<unknown>) =>
            cb(emCantRestore),
          ),
        } as unknown as DataSource,
        systemAccountService,
        getLoansUseCase,
      );

      await expect(useCaseCantRestore.execute(USER_ID, ALLOC_1_ID)).rejects.toThrow(
        BadRequestException,
      );
      expect(emCantRestore.delete).not.toHaveBeenCalled();
      expect(systemAccountService.deleteTransactionWithBalances).not.toHaveBeenCalled();
    });

    describe('getLatestDeletableLoanAllocation helper', () => {
      it('returns null for empty list or installments without allocations', () => {
        expect(getLatestDeletableLoanAllocation([])).toBeNull();
        expect(
          getLatestDeletableLoanAllocation([
            { id: 'inst-1', installmentNumber: 1, dueDate: '2026-11-05', allocations: [] },
            { id: 'inst-2', installmentNumber: 2, dueDate: '2026-12-05', allocations: null },
          ]),
        ).toBeNull();
      });

      it('selects highest installmentNumber DESC and breaks ties by dueDate DESC', () => {
        const resByNumber = getLatestDeletableLoanAllocation([
          {
            id: 'inst-1',
            installmentNumber: 1,
            dueDate: '2026-12-10',
            allocations: [{ id: 'a1', paidAt: '2026-12-10', createdAt: '2026-12-10T10:00:00Z' }],
          },
          {
            id: 'inst-2',
            installmentNumber: 2,
            dueDate: '2026-11-05',
            allocations: [{ id: 'a2', paidAt: '2026-11-05', createdAt: '2026-11-05T10:00:00Z' }],
          },
        ]);
        expect(resByNumber?.allocationId).toBe('a2');

        const resByDueDate = getLatestDeletableLoanAllocation([
          {
            id: 'inst-2a',
            installmentNumber: 2,
            dueDate: new Date('2026-11-05T00:00:00Z'),
            allocations: [{ id: 'a2a', paidAt: '2026-11-05', createdAt: '2026-11-05T10:00:00Z' }],
          },
          {
            id: 'inst-2b',
            installmentNumber: 2,
            dueDate: new Date('2026-12-05T00:00:00Z'),
            allocations: [{ id: 'a2b', paidAt: '2026-12-05', createdAt: '2026-12-05T10:00:00Z' }],
          },
        ]);
        expect(resByDueDate?.allocationId).toBe('a2b');
      });

      it('orders intra-installment allocations by createdAt DESC (including retroactive paidAt), then paidAt DESC, then id DESC', () => {
        // Retroactive payment: createdAt is newer even though paidAt is earlier
        const retroactive = getLatestDeletableLoanAllocation([
          {
            id: 'inst-1',
            installmentNumber: 1,
            dueDate: '2026-11-05',
            allocations: [
              { id: 'alloc-old', paidAt: '2026-11-20', createdAt: '2026-11-20T10:00:00Z' },
              { id: 'alloc-retro', paidAt: '2026-11-01', createdAt: '2026-11-25T10:00:00.000Z' },
            ],
          },
        ]);
        expect(retroactive?.allocationId).toBe('alloc-retro');

        // Tie on createdAt (equivalent ISO Z vs .000Z) -> tie-break by paidAt DESC
        const tieCreated = getLatestDeletableLoanAllocation([
          {
            id: 'inst-1',
            installmentNumber: 1,
            dueDate: '2026-11-05',
            allocations: [
              { id: 'alloc-earlier', paidAt: '2026-11-02', createdAt: '2026-11-20T10:00:00Z' },
              { id: 'alloc-later', paidAt: '2026-11-05', createdAt: '2026-11-20T10:00:00.000Z' },
            ],
          },
        ]);
        expect(tieCreated?.allocationId).toBe('alloc-later');

        // Tie on createdAt (null/undefined/invalid Date) and paidAt -> tie-break by id DESC and safe createdAt: ''
        const tiePaidAndInvalid = getLatestDeletableLoanAllocation([
          {
            id: 'inst-1',
            installmentNumber: 1,
            dueDate: '2026-11-05',
            allocations: [
              { id: 'alloc-a', paidAt: '2026-11-05', createdAt: null },
              { id: 'alloc-b', paidAt: '2026-11-05', createdAt: new Date('invalid') },
            ],
          },
        ]);
        expect(tiePaidAndInvalid).toEqual({
          allocationId: 'alloc-b',
          installmentId: 'inst-1',
          installmentNumber: 1,
          paidAt: '2026-11-05',
          createdAt: '',
        });
      });
    });
  });

  describe('UpdateLoanPlanUseCase', () => {
    function buildUpdateContext() {
      const bankAcc = {
        id: ACC_BANK_ID,
        userId: USER_ID,
        name: 'Banco Itaú',
        type: 'ASSET',
        status: 'ACTIVE',
        isCashOrBank: true,
        isControlAccount: false,
      } as AccountEntity;
      const interestAcc = {
        id: ACC_INTEREST_ID,
        userId: USER_ID,
        name: 'Intereses',
        type: 'EXPENSE',
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
      } as AccountEntity;
      const insuranceAcc = {
        id: ACC_INSURANCE_ID,
        userId: USER_ID,
        name: 'Seguros',
        type: 'EXPENSE',
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
      } as AccountEntity;
      const incomeAcc = {
        id: ACC_INCOME_ID,
        userId: USER_ID,
        name: 'Quita de Deuda',
        type: 'INCOME',
        status: 'ACTIVE',
        isCashOrBank: false,
        isControlAccount: false,
      } as AccountEntity;
      const capitalAcc = {
        id: ACC_CAPITAL_ID,
        userId: USER_ID,
        name: 'Capital Inicial',
        type: 'EQUITY',
        status: 'ACTIVE',
      } as AccountEntity;

      const liabilityAcc = {
        id: ACC_LIABILITY_ID,
        userId: USER_ID,
        name: 'Préstamo Personal',
        type: 'LIABILITY',
        status: 'ACTIVE',
      } as AccountEntity;

      const colInt = {
        id: COL_INT_ID,
        loanId: LOAN_ID,
        name: 'Interés',
        expenseAccountId: ACC_INTEREST_ID,
        isActive: true,
        sortOrder: 0,
      } as LoanChargeColumnEntity;

      const colSeg = {
        id: COL_SEG_ID,
        loanId: LOAN_ID,
        name: 'Seguros',
        expenseAccountId: ACC_INSURANCE_ID,
        isActive: true,
        sortOrder: 1,
      } as LoanChargeColumnEntity;

      const inst1Paid = {
        id: INST_1_ID,
        loanId: LOAN_ID,
        installmentNumber: 1,
        dueDate: '2026-11-05',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 50000, [COL_SEG_ID]: 10000 },
        allocations: [
          {
            id: ALLOC_1_ID,
            installmentId: INST_1_ID,
            transactionId: TX_PAY_ID,
            allocatedPrincipal: 500000,
            allocatedChargesJson: { [COL_INT_ID]: 50000 },
          },
        ],
      } as unknown as LoanInstallmentEntity;

      const inst2Partial = {
        id: INST_2_ID,
        loanId: LOAN_ID,
        installmentNumber: 2,
        dueDate: '2026-12-05',
        principalAmount: 500000,
        chargesJson: { [COL_INT_ID]: 40000 },
        allocations: [
          {
            id: 'alloc-2',
            installmentId: INST_2_ID,
            transactionId: 'tx-2',
            allocatedPrincipal: 200000,
            allocatedChargesJson: {},
          },
        ],
      } as unknown as LoanInstallmentEntity;

      const loan = {
        id: LOAN_ID,
        userId: USER_ID,
        name: 'Préstamo Personal',
        status: 'ACTIVE',
        annualRate: 13.5,
        startInstallmentNumber: 1,
        liabilityAccountId: ACC_LIABILITY_ID,
        liabilityAccount: liabilityAcc,
        currency: { id: CUR_PYG_ID, rateToBase: 1, decimalPlaces: 0 },
        chargeColumns: [colInt, colSeg],
        installments: [inst1Paid, inst2Partial],
      } as unknown as LoanEntity;

      const em: any = {
        findOne: jest.fn(async (entity: any, opts: any) => {
          if (entity === LoanEntity) return loan;
          if (entity === AccountEntity) {
            if (opts?.where?.id === ACC_BANK_ID) return bankAcc;
            if (opts?.where?.id === ACC_INTEREST_ID) return interestAcc;
            if (opts?.where?.id === ACC_INSURANCE_ID) return insuranceAcc;
            if (opts?.where?.id === ACC_INCOME_ID) return incomeAcc;
          }
          return null;
        }),
        create: jest.fn((_e: any, data: any) => ({ ...data })),
        save: jest.fn(async (_e: any, data: any) => data),
        update: jest.fn().mockResolvedValue({ affected: 1 }),
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
      };

      const systemAccountService = {
        getOrCreateSystemAccount: jest.fn().mockResolvedValue(capitalAcc),
        resolveUniqueAccountName: jest.fn().mockImplementation(async (_em, _u, n) => n),
        postDoubleEntry: jest.fn().mockResolvedValue({ transaction: { id: 'tx-adj' } }),
      } as unknown as SystemAccountService;

      const getLoansUseCase = {
        getById: jest.fn().mockResolvedValue({ id: LOAN_ID }),
      } as unknown as GetLoansUseCase;

      const dataSource = {
        transaction: jest.fn((_iso: any, cb: any) => cb(em)),
      } as unknown as DataSource;

      const userCurrencyService = {
        getRateToBase: jest.fn().mockResolvedValue(1),
      } as any;

      return {
        useCase: new UpdateLoanPlanUseCase(
          dataSource,
          systemAccountService,
          getLoansUseCase,
          userCurrencyService,
        ),
        em,
        systemAccountService,
      };
    }

    it('rejects missing adjustment on capital change, protects PAID/PARTIAL invariants, and handles column archive vs delete', async () => {
      const { useCase, systemAccountService } = buildUpdateContext();

      // Paid principal = 200k on inst2 => pending = 300k. Changing to 250k fails without adjustment
      await expect(
        useCase.execute(USER_ID, LOAN_ID, {
          name: 'Préstamo Personal',
          annualRate: 13.5,
          chargeColumns: [
            {
              id: COL_INT_ID,
              clientKey: COL_INT_ID,
              name: 'Interés',
              expenseAccountId: ACC_INTEREST_ID,
              isActive: true,
              sortOrder: 0,
            },
          ],
          installments: [
            {
              id: INST_2_ID,
              installmentNumber: 2,
              dueDate: '2026-12-05',
              principalAmount: 450000,
              charges: {},
            },
          ],
          capitalAdjustment: null,
        }),
      ).rejects.toThrow(BadRequestException);

      // Cannot lower principal below paidPrincipal (200k)
      await expect(
        useCase.execute(USER_ID, LOAN_ID, {
          name: 'Préstamo Personal',
          annualRate: 13.5,
          chargeColumns: [
            {
              id: COL_INT_ID,
              clientKey: COL_INT_ID,
              name: 'Interés',
              expenseAccountId: ACC_INTEREST_ID,
              isActive: true,
              sortOrder: 0,
            },
          ],
          installments: [
            {
              id: INST_2_ID,
              installmentNumber: 2,
              dueDate: '2026-12-05',
              principalAmount: 150000,
              charges: {},
            },
          ],
          capitalAdjustment: {
            type: 'CASH_TRANSFER',
            cashAccountId: ACC_BANK_ID,
            adjustmentDate: '2026-11-20',
          },
        }),
      ).rejects.toThrow(BadRequestException);

      // Rebaja (-100k) via CASH_TRANSFER credits bank & debits liability; colInt archived if omitted, colSeg physically deleted
      const ctx2 = buildUpdateContext();
      await ctx2.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Reestructurado',
        annualRate: 10,
        chargeColumns: [], // omit both: colInt has allocations (archived), colSeg has none (deleted)
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 400000, // pending goes 300k -> 200k => delta = -100k
            charges: {},
          },
        ],
        capitalAdjustment: {
          type: 'CASH_TRANSFER',
          cashAccountId: ACC_BANK_ID,
          adjustmentDate: '2026-11-21',
        },
      });

      expect(ctx2.em.save).toHaveBeenCalledWith(
        LoanChargeColumnEntity,
        expect.objectContaining({ id: COL_INT_ID, isActive: false }),
      );
      expect(ctx2.em.delete).toHaveBeenCalledWith(LoanChargeColumnEntity, { id: COL_SEG_ID });
      expect(ctx2.systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
        ctx2.em,
        USER_ID,
        expect.objectContaining({
          debitAccountId: ACC_LIABILITY_ID,
          creditAccountId: ACC_BANK_ID,
          amountBase: 100000,
          originModule: 'LOAN',
          originEntityId: LOAN_ID,
        }),
      );
      expect(systemAccountService.postDoubleEntry).not.toHaveBeenCalled();
    });

    it('enforces CATEGORY polarity (INCOME for reduction, EXPENSE for increase) and supports CAPITAL_ADJUSTMENT', async () => {
      const { useCase, em, systemAccountService } = buildUpdateContext();

      // Increase (+100k) with INCOME category rejected
      await expect(
        useCase.execute(USER_ID, LOAN_ID, {
          name: 'Préstamo Personal',
          annualRate: 13.5,
          chargeColumns: [
            {
              id: COL_INT_ID,
              clientKey: COL_INT_ID,
              name: 'Interés',
              expenseAccountId: ACC_INTEREST_ID,
              isActive: true,
              sortOrder: 0,
            },
          ],
          installments: [
            {
              id: INST_2_ID,
              installmentNumber: 2,
              dueDate: '2026-12-05',
              principalAmount: 600000,
              charges: {},
            },
          ],
          capitalAdjustment: {
            type: 'CATEGORY',
            categoryAccountId: ACC_INCOME_ID,
            adjustmentDate: '2026-11-21',
          },
        }),
      ).rejects.toThrow(BadRequestException);

      // Increase (+100k) with CAPITAL_ADJUSTMENT debits CAPITAL & credits liability
      const ctxCap = buildUpdateContext();
      await ctxCap.useCase.execute(USER_ID, LOAN_ID, {
        name: 'Préstamo Personal',
        annualRate: 13.5,
        chargeColumns: [
          {
            id: COL_INT_ID,
            clientKey: COL_INT_ID,
            name: 'Interés',
            expenseAccountId: ACC_INTEREST_ID,
            isActive: true,
            sortOrder: 0,
          },
        ],
        installments: [
          {
            id: INST_2_ID,
            installmentNumber: 2,
            dueDate: '2026-12-05',
            principalAmount: 600000,
            charges: {},
          },
        ],
        capitalAdjustment: {
          type: 'CAPITAL_ADJUSTMENT',
          adjustmentDate: '2026-11-21',
        },
      });

      expect(ctxCap.systemAccountService.postDoubleEntry).toHaveBeenCalledWith(
        ctxCap.em,
        USER_ID,
        expect.objectContaining({
          debitAccountId: ACC_CAPITAL_ID,
          creditAccountId: ACC_LIABILITY_ID,
          amountBase: 100000,
        }),
      );
      expect(em.save).not.toHaveBeenCalledWith(LoanEntity, expect.anything());
      expect(systemAccountService.postDoubleEntry).not.toHaveBeenCalled();
    });
  });

  describe('DeleteLoanUseCase', () => {
    function buildDeleteContext(scenario: 'BLOCKED' | 'CLEAN' | 'WITH_ADJUSTMENTS') {
      const liabilityAccount = {
        id: ACC_LIABILITY_ID,
        userId: USER_ID,
        status: 'ACTIVE',
      } as AccountEntity;

      const loan = {
        id: LOAN_ID,
        userId: USER_ID,
        status: 'ACTIVE',
        liabilityAccountId: ACC_LIABILITY_ID,
        liabilityAccount,
        initialTransactionId: TX_INIT_ID,
        installments:
          scenario === 'BLOCKED'
            ? [
                {
                  id: INST_1_ID,
                  allocations: [
                    {
                      id: ALLOC_1_ID,
                      transactionId: TX_PAY_ID,
                    },
                  ],
                },
              ]
            : [{ id: INST_1_ID, allocations: [] }],
      } as unknown as LoanEntity;

      const loanTxs =
        scenario === 'WITH_ADJUSTMENTS'
          ? [{ id: TX_INIT_ID }, { id: 'tx-adj-1' }, { id: 'tx-adj-2' }]
          : [{ id: TX_INIT_ID }];

      const em: any = {
        findOne: jest.fn(async () => loan),
        find: jest.fn(async () => loanTxs),
        delete: jest.fn().mockResolvedValue({ affected: 1 }),
        save: jest.fn(async (_e: any, data: any) => data),
      };

      const systemAccountService = {
        deleteTransactionWithBalances: jest.fn().mockResolvedValue(undefined),
      } as unknown as SystemAccountService;

      const dataSource = {
        transaction: jest.fn((_iso: any, cb: any) => cb(em)),
      } as unknown as DataSource;

      return {
        useCase: new DeleteLoanUseCase(dataSource, systemAccountService),
        em,
        systemAccountService,
      };
    }

    it('blocks deletion when active installment payments exist, and cleanly deletes loans with or without capital adjustments', async () => {
      const blocked = buildDeleteContext('BLOCKED');
      await expect(blocked.useCase.execute(USER_ID, LOAN_ID)).rejects.toThrow(BadRequestException);

      const clean = buildDeleteContext('CLEAN');
      const cleanRes = await clean.useCase.execute(USER_ID, LOAN_ID);
      expect(cleanRes).toEqual({ success: true, action: 'DELETED' });
      expect(clean.em.delete).toHaveBeenCalledWith(LoanInstallmentEntity, { loanId: LOAN_ID });
      expect(clean.em.delete).toHaveBeenCalledWith(LoanChargeColumnEntity, { loanId: LOAN_ID });
      expect(clean.em.delete).toHaveBeenCalledWith(LoanEntity, { id: LOAN_ID, userId: USER_ID });
      expect(clean.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
        clean.em,
        USER_ID,
        TX_INIT_ID,
      );
      expect(clean.em.delete).toHaveBeenCalledWith(AccountPeriodBalanceEntity, {
        accountId: ACC_LIABILITY_ID,
      });
      expect(clean.em.delete).toHaveBeenCalledWith(BudgetItemEntity, {
        accountId: ACC_LIABILITY_ID,
      });
      expect(clean.em.delete).toHaveBeenCalledWith(AccountEntity, {
        id: ACC_LIABILITY_ID,
        userId: USER_ID,
      });

      const withAdj = buildDeleteContext('WITH_ADJUSTMENTS');
      const adjRes = await withAdj.useCase.execute(USER_ID, LOAN_ID);
      expect(adjRes).toEqual({ success: true, action: 'DELETED' });
      expect(withAdj.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledTimes(3);
      expect(withAdj.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
        withAdj.em,
        USER_ID,
        TX_INIT_ID,
      );
      expect(withAdj.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
        withAdj.em,
        USER_ID,
        'tx-adj-1',
      );
      expect(withAdj.systemAccountService.deleteTransactionWithBalances).toHaveBeenCalledWith(
        withAdj.em,
        USER_ID,
        'tx-adj-2',
      );
    });

    it('throws NotFoundException when loan does not exist', async () => {
      const em: any = { findOne: jest.fn().mockResolvedValue(null) };
      const dataSource = {
        transaction: jest.fn((_iso: any, cb: any) => cb(em)),
      } as unknown as DataSource;
      const useCase = new DeleteLoanUseCase(dataSource, {} as SystemAccountService);
      await expect(useCase.execute(USER_ID, 'missing-id')).rejects.toThrow(NotFoundException);
    });
  });

  describe('Spec 00 Integration (LoanCashFlowAdapter -> CashFlow, BudgetControl & IncomeStatement)', () => {
    const createLoanAdapterWithSampleInstallments = () => {
      const qbMock = {
        innerJoinAndSelect: jest.fn().mockReturnThis(),
        leftJoinAndSelect: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        addOrderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([
          {
            id: INST_1_ID,
            loanId: LOAN_ID,
            installmentNumber: 1,
            dueDate: '2026-12-10',
            principalAmount: 1000, // USD
            chargesJson: { [COL_INT_ID]: 100, [COL_SEG_ID]: 20 },
            allocations: [
              {
                id: ALLOC_1_ID,
                installmentId: INST_1_ID,
                transactionId: TX_PAY_ID,
                allocatedPrincipal: 400, // pendingPrincipal = 600 USD
                allocatedChargesJson: { [COL_INT_ID]: 100 }, // pendingInterest = 0, pendingSeg = 20 USD
                paidAt: '2026-12-01',
              },
            ],
            loan: {
              id: LOAN_ID,
              userId: USER_ID,
              name: 'Préstamo Auto Itaú',
              status: 'ACTIVE',
              liabilityAccountId: ACC_LIABILITY_ID,
              currencyId: CUR_USD_ID,
              currency: { code: 'USD', rateToBase: 7000, decimalPlaces: 2 },
              initialTransaction: { id: TX_INIT_ID },
              chargeColumns: [
                {
                  id: COL_INT_ID,
                  name: 'Interés',
                  expenseAccountId: ACC_INTEREST_ID,
                  isActive: true,
                },
                {
                  id: COL_SEG_ID,
                  name: 'Seguros',
                  expenseAccountId: ACC_INSURANCE_ID,
                  isActive: true,
                },
              ],
            },
          },
        ]),
      };
      return new LoanCashFlowAdapter(
        {
          createQueryBuilder: jest.fn(() => qbMock),
        } as any,
        {
          getRateMapForUser: jest.fn().mockResolvedValue(new Map([[CUR_USD_ID, 7000]])),
        } as any,
      );
    };

    it('projects pending principal to liabilityAccountId (Q4) and pending charges grouped by expenseAccountId', async () => {
      const adapter = createLoanAdapterWithSampleInstallments();
      const items = await adapter.getScheduledCashFlowItems(USER_ID, '2026-12-01', '2026-12-31');

      expect(items).toHaveLength(2);
      expect(items[0]).toEqual(
        expect.objectContaining({
          dueDate: '2026-12-10',
          periodName: '2026-12',
          amount: 4200000, // 600 USD * 7000
          direction: 'OUTFLOW',
          categoryAccountId: ACC_LIABILITY_ID,
          controlAccountId: ACC_LIABILITY_ID,
          sourceType: 'LOAN',
          sourceId: INST_1_ID,
          loanId: LOAN_ID,
        }),
      );
      expect(items[1]).toEqual(
        expect.objectContaining({
          dueDate: '2026-12-10',
          periodName: '2026-12',
          amount: 140000, // 20 USD * 7000
          direction: 'OUTFLOW',
          categoryAccountId: ACC_INSURANCE_ID,
          sourceType: 'LOAN',
          sourceId: INST_1_ID,
          loanId: LOAN_ID,
        }),
      );
    });

    it('feeds CashFlowStatementForecastUseCase, GetBudgetControlUseCase, and IncomeStatementForecastUseCase', async () => {
      const adapter = createLoanAdapterWithSampleInstallments();
      const periodDec = {
        id: 'p-dec',
        userId: USER_ID,
        name: '2026-12',
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        status: 'PLANNING',
      } as PeriodEntity;

      const reportAccounts = [
        {
          id: ACC_BANK_ID,
          userId: USER_ID,
          name: 'Banco Itaú',
          type: 'ASSET',
          isCashOrBank: true,
          isControlAccount: false,
          status: 'ACTIVE',
        },
        {
          id: ACC_LIABILITY_ID,
          userId: USER_ID,
          name: 'Préstamo Auto Itaú',
          type: 'LIABILITY',
          isCashOrBank: false,
          isControlAccount: true,
          controlType: 'LOAN',
          status: 'ACTIVE',
        },
        {
          id: ACC_INSURANCE_ID,
          userId: USER_ID,
          name: 'Seguros',
          type: 'EXPENSE',
          isCashOrBank: false,
          isControlAccount: false,
          status: 'ACTIVE',
        },
      ] as AccountEntity[];

      // 1. CashFlowStatementForecastUseCase
      const reportEmMock: any = {
        findOne: jest.fn(async (entity: any) => {
          if (entity === PeriodEntity) return periodDec;
          if (entity === BudgetEntity) return null;
          return null;
        }),
        find: jest.fn(async (entity: any) => {
          if (entity === AccountEntity) return reportAccounts;
          if (entity === AccountPeriodBalanceEntity) return [];
          if (entity === PeriodEntity) return [periodDec];
          if (entity === TransactionEntity) return [];
          return [];
        }),
        getRepository: jest.fn(() => ({
          createQueryBuilder: jest.fn(() => ({
            where: jest.fn().mockReturnThis(),
            andWhere: jest.fn().mockReturnThis(),
            orderBy: jest.fn().mockReturnThis(),
            getOne: jest.fn().mockResolvedValue(null),
          })),
        })),
      };
      const periodRepoMock: any = {
        manager: {
          transaction: jest.fn(async (cb: any) => cb(reportEmMock)),
        },
      };

      const cfUseCase = new CashFlowStatementForecastUseCase(
        periodRepoMock,
        {} as any,
        {} as any,
        undefined,
        adapter,
      );
      const cashFlow = await cfUseCase.execute(USER_ID, '2026-12', true, new Date(2026, 10, 15), 1);
      const cfMonth = cashFlow.months.find((m) => m.periodName === '2026-12');
      expect(cfMonth?.egresosOperativos).toBe(140000);
      expect(cfMonth?.salidasActivoPasivo).toBe(4200000);
      expect(cfMonth?.totalSalidas).toBe(4340000);
      expect(
        cashFlow.accounts.find((a) => a.accountId === ACC_INSURANCE_ID)?.outflowValues['p-dec'],
      ).toBe(140000);
      expect(
        cashFlow.accounts.find((a) => a.accountId === ACC_LIABILITY_ID)?.outflowValues['p-dec'],
      ).toBe(4200000);

      // 2. GetBudgetControlUseCase (Egresos quadrant committed = 140,000; control account excluded)
      const budgetAccountQb = {
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([reportAccounts[2]]),
      };
      const budgetEntryQb = {
        innerJoinAndSelect: jest.fn().mockReturnThis(),
        innerJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        andWhere: jest.fn().mockReturnThis(),
        getMany: jest.fn().mockResolvedValue([]),
      };
      const budgetEmMock: any = {
        findOne: jest.fn(async (entity: any) => {
          if (entity === PeriodEntity) return periodDec;
          if (entity === BudgetEntity) {
            return {
              id: 'budget-1',
              userId: USER_ID,
              periodId: 'p-dec',
              items: [
                {
                  id: 'bi-1',
                  accountId: ACC_INSURANCE_ID,
                  amount: 200000,
                  cashFlowDirection: CashFlowDirection.EGRESO_EFECTIVO,
                },
              ],
            } as unknown as BudgetEntity;
          }
          return null;
        }),
        createQueryBuilder: jest.fn((entity: any) => {
          if (entity === AccountEntity) return budgetAccountQb;
          if (entity === JournalEntryEntity) return budgetEntryQb;
          return budgetAccountQb;
        }),
      };

      const budgetUseCase = new GetBudgetControlUseCase(
        { transaction: jest.fn((cb: any) => cb(budgetEmMock)) } as any,
        undefined,
        adapter,
      );
      const budget = await budgetUseCase.execute(USER_ID, 'p-dec');
      const expenseSection = budget.sections?.find(
        (s) => s.sectionKey === BudgetMatrixSectionKey.GASTOS_VIDA,
      );
      const insLine = expenseSection?.items.find((i) => i.accountId === ACC_INSURANCE_ID);
      expect(insLine?.committed).toBe(140000);
      expect(insLine?.available).toBe(60000);

      // 3. IncomeStatementForecastUseCase (charges flow to expense lines, liability capital does NOT hit P&L)
      const isUseCase = new IncomeStatementForecastUseCase(
        periodRepoMock,
        {} as any,
        {} as any,
        adapter,
      );
      const isForecast = await isUseCase.execute(
        USER_ID,
        '2026-12',
        true,
        new Date(2026, 10, 15),
        1,
      );
      const isMonth = isForecast.months.find((m) => m.periodName === '2026-12');
      expect(isMonth?.expense).toBe(140000);
    });
  });
});
