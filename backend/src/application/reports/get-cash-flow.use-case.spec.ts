import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { CashFlowStatementForecastUseCase } from './cash-flow-statement.use-case';
import { PeriodEntity } from '../../infrastructure/database/entities/period.entity';
import { AccountPeriodBalanceEntity } from '../../infrastructure/database/entities/account-period-balance.entity';
import { BudgetEntity } from '../../infrastructure/database/entities/budget.entity';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardCashFlowAdapter } from '../credit-cards/credit-card-cash-flow.adapter';

describe('CashFlowStatementForecastUseCase (US4)', () => {
  let useCase: CashFlowStatementForecastUseCase;
  let entityManagerMock: any;
  let ccAdapterMock: { getScheduledCashFlowItems: jest.Mock };

  beforeEach(async () => {
    entityManagerMock = {
      findOne: jest.fn(),
      find: jest.fn(),
      getRepository: jest.fn(),
    };
    ccAdapterMock = {
      getScheduledCashFlowItems: jest.fn().mockResolvedValue([]),
    };

    const periodRepoMock = {
      manager: {
        transaction: jest.fn((cb) => cb(entityManagerMock)),
      },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CashFlowStatementForecastUseCase,
        {
          provide: getRepositoryToken(PeriodEntity),
          useValue: periodRepoMock,
        },
        {
          provide: getRepositoryToken(AccountPeriodBalanceEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(BudgetEntity),
          useValue: {},
        },
        {
          provide: getRepositoryToken(AccountEntity),
          useValue: {},
        },
        {
          provide: CreditCardCashFlowAdapter,
          useValue: ccAdapterMock,
        },
      ],
    }).compile();

    useCase = module.get<CashFlowStatementForecastUseCase>(CashFlowStatementForecastUseCase);
  });

  it('should calculate initialCash, netFlow, and finalCash from AccountPeriodBalanceEntity for liquid accounts', async () => {
    const mockPeriod = {
      id: 'p-1',
      name: '2026-01',
      startDate: '2026-01-01',
      endDate: '2026-01-31',
      status: 'CLOSED',
    };

    const mockAccounts: Partial<AccountEntity>[] = [
      { id: 'cash-1', name: 'Efectivo', type: 'ASSET', isCashOrBank: true, userId: 'user-1' },
      { id: 'exp-1', name: 'Comida', type: 'EXPENSE', isCashOrBank: false, userId: 'user-1' },
    ];

    const mockBalances: Partial<AccountPeriodBalanceEntity>[] = [
      {
        id: 'bal-cash',
        periodId: 'p-1',
        openingBalance: 1000,
        totalDebits: 500,
        totalCredits: 100,
        account: {
          id: 'cash-1',
          name: 'Efectivo',
          type: 'ASSET',
          isCashOrBank: true,
        } as AccountEntity,
      },
      {
        id: 'bal-exp',
        periodId: 'p-1',
        openingBalance: 0,
        totalDebits: 100,
        totalCredits: 0,
        account: {
          id: 'exp-1',
          name: 'Comida',
          type: 'EXPENSE',
          isCashOrBank: false,
        } as AccountEntity,
      },
    ];

    entityManagerMock.findOne.mockImplementation((entity: any, _opts: any) => {
      if (entity === PeriodEntity) return Promise.resolve(mockPeriod);
      return Promise.resolve(null);
    });

    entityManagerMock.find.mockImplementation((entity: any, opts: any) => {
      if (entity === PeriodEntity) return Promise.resolve([mockPeriod]);
      if (entity === AccountEntity) return Promise.resolve(mockAccounts);
      if (entity === AccountPeriodBalanceEntity) {
        if (opts?.where?.account?.isCashOrBank) {
          return Promise.resolve([mockBalances[0]]);
        }
        return Promise.resolve(mockBalances);
      }
      return Promise.resolve([]);
    });

    const result = await useCase.execute('user-1', '2026-01', false, new Date('2026-06-01'));

    expect(result.months).toHaveLength(12);
    const month = result.months[0];
    expect(month.initialCash).toBe(1000);
    // debits (500) - credits (100) = 400 net cash flow
    expect(month.netFlow).toBe(400);
    expect(month.finalCash).toBe(1400);
    expect(month.egresosOperativos).toBe(100);
  });

  it('should support startPeriod as YYYY-MM without fiscalYearId and compute 12 rolling months', async () => {
    const mockPeriods: any[] = [];
    for (let i = 1; i <= 12; i++) {
      const monthStr = String(i).padStart(2, '0');
      mockPeriods.push({
        id: `p-${i}`,
        name: `2026-${monthStr}`,
        startDate: `2026-${monthStr}-01`,
        endDate: `2026-${monthStr}-28`,
        status: i <= 6 ? 'CLOSED' : 'OPEN',
      });
    }

    const mockCashAccount: Partial<AccountEntity> = {
      id: 'cash-1',
      name: 'Banco',
      type: 'ASSET',
      isCashOrBank: true,
      userId: 'user-1',
    };

    entityManagerMock.findOne.mockImplementation((entity: any, _opts: any) => {
      if (entity === PeriodEntity) return Promise.resolve(mockPeriods[0]);
      return Promise.resolve(null);
    });

    entityManagerMock.find.mockImplementation((entity: any, _opts?: any) => {
      if (entity === PeriodEntity) {
        return Promise.resolve(mockPeriods);
      }
      if (entity === AccountEntity) {
        return Promise.resolve([mockCashAccount]);
      }
      if (entity === AccountPeriodBalanceEntity) {
        return Promise.resolve([
          {
            id: 'bal-cash',
            periodId: 'p-1',
            openingBalance: 5000,
            totalDebits: 2000,
            totalCredits: 1000,
            account: mockCashAccount as AccountEntity,
          },
        ]);
      }
      return Promise.resolve([]);
    });

    const result = await useCase.execute('user-1', '2026-01', true, new Date('2026-06-15'));

    expect(result.months).toHaveLength(12);
    expect(result.months[0].initialCash).toBe(5000);
    expect(result.months[0].netFlow).toBe(1000); // 2000 debits - 1000 credits
    expect(result.months[0].finalCash).toBe(6000);
  });

  it('should categorize asset movements as investing and liability movements as financing in Real Cash Flow', async () => {
    const mockPeriod = {
      id: 'p-1',
      name: '2026-05',
      startDate: '2026-05-01',
      endDate: '2026-05-31',
      status: 'CLOSED',
    };

    const mockAccounts: Partial<AccountEntity>[] = [
      { id: 'cash-1', name: 'Banco', type: 'ASSET', isCashOrBank: true, userId: 'user-1' },
      { id: 'inv-1', name: 'Acciones', type: 'ASSET', isCashOrBank: false, userId: 'user-1' },
      { id: 'debt-1', name: 'Préstamo', type: 'LIABILITY', isCashOrBank: false, userId: 'user-1' },
    ];

    const mockBalances: Partial<AccountPeriodBalanceEntity>[] = [
      {
        id: 'bal-cash',
        periodId: 'p-1',
        openingBalance: 10000,
        totalDebits: 1000,
        totalCredits: 3000,
        account: mockAccounts[0] as AccountEntity,
      },
      {
        id: 'bal-inv',
        periodId: 'p-1',
        openingBalance: 5000,
        totalDebits: 2000, // bought 2000 in shares (outflow/investment)
        totalCredits: 0,
        account: mockAccounts[1] as AccountEntity,
      },
      {
        id: 'bal-debt',
        periodId: 'p-1',
        openingBalance: 8000,
        totalDebits: 1000, // repaid 1000 debt (outflow/financing)
        totalCredits: 0,
        account: mockAccounts[2] as AccountEntity,
      },
    ];

    entityManagerMock.findOne.mockImplementation((entity: any, _opts: any) => {
      if (entity === PeriodEntity) return Promise.resolve(mockPeriod);
      return Promise.resolve(null);
    });

    entityManagerMock.find.mockImplementation((entity: any, opts: any) => {
      if (entity === PeriodEntity) return Promise.resolve([mockPeriod]);
      if (entity === AccountEntity) return Promise.resolve(mockAccounts);
      if (entity === AccountPeriodBalanceEntity) {
        if (opts?.where?.account?.isCashOrBank) {
          return Promise.resolve([mockBalances[0]]);
        }
        return Promise.resolve(mockBalances);
      }
      return Promise.resolve([]);
    });

    const result = await useCase.execute('user-1', '2026-05', false, new Date('2026-06-01'));
    expect(result.months).toHaveLength(12);
    expect(result.months[0].initialCash).toBe(10000);
    expect(result.months[0].salidasActivoPasivo).toBe(3000); // 2000 inv + 1000 debt
  });

  it('absorbs Q2 budget on credit card purchase (and reverts on refund) in ACTUAL without inflating netFlow, plus emits Q4 scheduled items', async () => {
    const octPeriod = {
      id: 'p-oct',
      name: '2026-10',
      startDate: '2026-10-01',
      endDate: '2026-10-31',
      status: 'OPEN',
    };

    const mockAccounts: Partial<AccountEntity>[] = [
      { id: 'cash-1', name: 'Banco', type: 'ASSET', isCashOrBank: true, userId: 'user-1' },
      {
        id: 'exp-food',
        name: 'Alimentación',
        type: 'EXPENSE',
        isCashOrBank: false,
        userId: 'user-1',
      },
      {
        id: 'cc-liab',
        name: 'Visa Itaú',
        type: 'LIABILITY',
        isCashOrBank: false,
        isControlAccount: true,
        controlType: 'CREDIT_CARD',
        userId: 'user-1',
      },
    ];

    const octTxs = [
      // Purchase 450,000 on card (touchesCash = false)
      {
        id: 'tx-purchase',
        accountingDate: '2026-10-12',
        entries: [
          {
            accountId: 'exp-food',
            entryType: 'DEBIT',
            amountBase: 450000,
            account: mockAccounts[1],
          },
          {
            accountId: 'cc-liab',
            entryType: 'CREDIT',
            amountBase: 450000,
            account: mockAccounts[2],
          },
        ],
      },
      // Refund 90,000 on card (touchesCash = false)
      {
        id: 'tx-refund',
        accountingDate: '2026-10-15',
        entries: [
          { accountId: 'cc-liab', entryType: 'DEBIT', amountBase: 90000, account: mockAccounts[2] },
          {
            accountId: 'exp-food',
            entryType: 'CREDIT',
            amountBase: 90000,
            account: mockAccounts[1],
          },
        ],
      },
    ];

    const octBudget = {
      id: 'b-oct',
      periodId: 'p-oct',
      userId: 'user-1',
      items: [{ accountId: 'exp-food', amount: 2000000, account: mockAccounts[1] }],
    };

    ccAdapterMock.getScheduledCashFlowItems.mockResolvedValue([
      {
        dueDate: '2026-11-10',
        periodName: '2026-11',
        amount: 360000,
        direction: 'OUTFLOW',
        categoryAccountId: 'cc-liab',
        controlAccountId: 'cc-liab',
        sourceType: 'CREDIT_CARD',
        sourceId: 'card-1:2026-11:outflow',
        label: 'Visa Itaú · Pago estimado (2026-11)',
      },
    ]);

    entityManagerMock.findOne.mockImplementation((entity: any, opts: any) => {
      if (entity === PeriodEntity) return Promise.resolve(octPeriod);
      if (entity === BudgetEntity && opts?.where?.periodId === 'p-oct') {
        return Promise.resolve(octBudget);
      }
      return Promise.resolve(null);
    });

    entityManagerMock.find.mockImplementation((entity: any) => {
      if (entity === PeriodEntity) return Promise.resolve([octPeriod]);
      if (entity === AccountEntity) return Promise.resolve(mockAccounts);
      if (entity === TransactionEntity) return Promise.resolve(octTxs);
      if (entity === CreditCardEntity)
        return Promise.resolve([{ id: 'card-1', openingTransactionId: null }]);
      if (entity === CreditCardStatementEntity) return Promise.resolve([]);
      if (entity === CreditCardInstallmentPlanEntity) return Promise.resolve([]);
      return Promise.resolve([]);
    });

    const result = await useCase.execute('user-1', undefined, true, new Date('2026-10-20'));
    const octMonth = result.months[0];
    const novMonth = result.months[1];
    // Oct Q2 remaining budget = 2,000,000 - (450,000 - 90,000) = 1,640,000; cash netFlow untouched (0 real cash)!
    expect(octMonth.egresosOperativos).toBe(1640000);
    expect(octMonth.netFlow).toBe(-1640000);
    // Nov PROYECTADO has exact OUTFLOW = 360,000 in Pasivo (Salidas de Activo/Pasivo)!
    expect(novMonth.salidasActivoPasivo).toBe(360000);
    // Combined cash outflow across Oct + Nov = 2,000,000 exact!
    expect(octMonth.egresosOperativos + novMonth.salidasActivoPasivo).toBe(2000000);
  });
});
