import { Account } from '@/accounts/domain/models/account.model';
import { AccountRepository } from '@/accounts/domain/repositories/account.repository';
import { CreateCommitmentUseCase } from '@/commitments/application/use-cases/create-commitment.use-case';
import { GetCommitmentsUseCase } from '@/commitments/application/use-cases/get-commitments.use-case';
import { Contact } from '@/commitments/domain/models/commitment.model';
import { CommitmentRepository } from '@/commitments/domain/repositories/commitment.repository';
import { ContactRepository } from '@/commitments/domain/repositories/contact.repository';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';

describe('CreateCommitmentUseCase (3 Origins & Double Entry)', () => {
  const userId = 'user-1';
  const contactId = '11111111-1111-4111-8111-111111111111';
  const arAccountId = '22222222-2222-4222-8222-222222222222';
  const apAccountId = '33333333-3333-4333-8333-333333333333';
  const capitalAccountId = '44444444-4444-4444-8444-444444444444';
  const incomeCatId = '55555555-5555-4555-8555-555555555555';
  const expenseCatId = '66666666-6666-4666-8666-666666666666';
  const cashAccountId = '77777777-7777-4777-8777-777777777777';

  let createUseCase: CreateCommitmentUseCase;
  let postDoubleEntrySpy: jest.Mock;
  let getByIdSpy: jest.Mock;
  let commitmentRepoMock: Partial<jest.Mocked<CommitmentRepository>>;

  const accountsMap: Record<string, Account> = {
    [incomeCatId]: new Account(incomeCatId, userId, 'Consultoría', 'INCOME', 'cur-1'),
    [expenseCatId]: new Account(expenseCatId, userId, 'Proveedor IT', 'EXPENSE', 'cur-1'),
    [cashAccountId]: new Account(
      cashAccountId,
      userId,
      'Banco Itaú',
      'ASSET',
      'cur-1',
      null,
      'ACTIVE',
      true,
    ),
  };

  beforeEach(() => {
    postDoubleEntrySpy = jest.fn().mockResolvedValue({
      transaction: { id: 'tx-init-1' },
      debitEntry: { id: 'je-d' },
      creditEntry: { id: 'je-c' },
    });
    getByIdSpy = jest.fn().mockResolvedValue({ id: 'com-1' });

    const txManagerMock = {
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    } as unknown as TransactionManager;

    const contactRepoMock = {
      findById: jest.fn(
        async (id: string) => new Contact(id, userId, 'Cliente / Proveedor Test', null),
      ),
    } as unknown as ContactRepository;

    const accountRepoMock = {
      findById: jest.fn(async (id: string) => accountsMap[id] ?? null),
    } as unknown as AccountRepository;

    commitmentRepoMock = {
      createCommitment: jest.fn(async (input) => ({
        id: 'com-1',
        ...input,
        createdAt: new Date(),
        installments: [],
        contactName: 'Cliente / Proveedor Test',
        categoryAccountName: null,
        cashAccountName: null,
        controlAccountName: 'Cuenta de Control',
        initialTransaction: null,
      })),
    };

    const systemServiceMock = {
      getOrCreateSystemAccount: jest.fn(async (_uid: string, role: string) => {
        const map: Record<string, string> = {
          ACCOUNTS_RECEIVABLE: arAccountId,
          ACCOUNTS_PAYABLE: apAccountId,
          CAPITAL: capitalAccountId,
        };
        if (!map[role]) {
          throw new Error(`Unexpected role passed to getOrCreateSystemAccount: ${String(role)}`);
        }
        return { id: map[role], systemRole: role };
      }),
      postDoubleEntry: postDoubleEntrySpy,
    };

    createUseCase = new CreateCommitmentUseCase(
      txManagerMock,
      contactRepoMock,
      accountRepoMock,
      commitmentRepoMock as unknown as CommitmentRepository,
      systemServiceMock as unknown as SystemAccountService,
      { getById: getByIdSpy } as unknown as GetCommitmentsUseCase,
    );
  });

  it('creates EXPENSE_DEBT (CATEGORY OUTFLOW): Debits Expense and Credits ACCOUNTS_PAYABLE', async () => {
    await createUseCase.execute(userId, {
      contactId,
      direction: 'OUTFLOW',
      originType: 'CATEGORY',
      categoryAccountId: expenseCatId,
      description: 'Factura pendiente nube',
      totalAmount: 500000,
      accountingDate: '2026-08-05',
      installments: [{ dueDate: '2026-09-05', amount: 500000 }],
    });

    expect(postDoubleEntrySpy).toHaveBeenCalledWith(userId, {
      accountingDate: '2026-08-05',
      description: '[Cuentas por pagar] Cliente / Proveedor Test — Factura pendiente nube',
      debitAccountId: expenseCatId,
      creditAccountId: apAccountId,
      amountBase: 500000,
      originModule: 'COMMITMENT',
    });
    expect(commitmentRepoMock.createCommitment).toHaveBeenCalled();
  });

  it('creates CASH_LOAN (CASH_TRANSFER INFLOW): Debits ACCOUNTS_RECEIVABLE and Credits Cash account', async () => {
    await createUseCase.execute(userId, {
      contactId,
      direction: 'INFLOW',
      originType: 'CASH_TRANSFER',
      cashAccountId,
      description: 'Préstamo a amigo',
      totalAmount: 1000000,
      accountingDate: '2026-08-05',
      installments: [
        { dueDate: '2026-09-01', amount: 500000 },
        { dueDate: null, amount: 500000 },
      ],
    });

    expect(postDoubleEntrySpy).toHaveBeenCalledWith(userId, {
      accountingDate: '2026-08-05',
      description: '[Cuentas por cobrar] Cliente / Proveedor Test — Préstamo a amigo',
      debitAccountId: arAccountId,
      creditAccountId: cashAccountId,
      amountBase: 1000000,
      originModule: 'COMMITMENT',
    });
  });

  it('creates LEGACY_BALANCE (CAPITAL INFLOW & OUTFLOW) against CAPITAL system account', async () => {
    await createUseCase.execute(userId, {
      contactId,
      direction: 'INFLOW',
      originType: 'CAPITAL_ADJUSTMENT',
      description: 'Saldo histórico a favor',
      totalAmount: 300000,
      accountingDate: '2026-08-01',
      installments: [{ dueDate: null, amount: 300000 }],
    });

    expect(postDoubleEntrySpy).toHaveBeenCalledWith(userId, {
      accountingDate: '2026-08-01',
      description: '[Cuentas por cobrar] Cliente / Proveedor Test — Saldo histórico a favor',
      debitAccountId: arAccountId,
      creditAccountId: capitalAccountId,
      amountBase: 300000,
      originModule: 'COMMITMENT',
    });
  });
});
