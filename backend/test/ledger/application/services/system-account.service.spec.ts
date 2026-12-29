import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { SystemAccountService } from '@/ledger/application/services/system-account.service';
import { Account, JournalEntry, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import {
  DomainInternalException,
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';

describe('SystemAccountService', () => {
  const userId = 'user-1';
  const arAccountId = '22222222-2222-4222-8222-222222222222';
  const cashAccountId = '77777777-7777-4777-8777-777777777777';

  const buildLedgerRepoMock = (
    overrides: Partial<jest.Mocked<LedgerRepository>> = {},
  ): jest.Mocked<LedgerRepository> => ({
    saveTransaction: jest.fn(),
    findTransactionById: jest.fn(),
    deleteTransaction: jest.fn(),
    rebuildTransactionEntries: jest.fn(),
    findAccountForUpdate: jest.fn(),
    findAccountsByIds: jest.fn(),
    findAccountBySystemRoleForUpdate: jest.fn(),
    findAccountByNameForUpdate: jest.fn(),
    findAccountsByUser: jest.fn(),
    createAccount: jest.fn(),
    saveAccount: jest.fn(),
    getCurrencyDecimalPlaces: jest.fn().mockResolvedValue(0),
    hasSubledgerLink: jest.fn().mockResolvedValue(null),
    ...overrides,
  });

  const buildTxManagerMock = (): TransactionManager =>
    ({
      runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
    }) as unknown as TransactionManager;

  describe('postDoubleEntry', () => {
    it('posts balanced debit/credit entries and updates period balances', async () => {
      const ensurePeriodMock = { ensurePeriod: jest.fn().mockResolvedValue({ id: 'p-1' }) };
      const balanceUpdateMock = { updateBalances: jest.fn().mockResolvedValue(undefined) };
      const userCurrencyServiceMock = {
        getUserBaseCurrency: jest
          .fn()
          .mockResolvedValue({ id: 'cur-pyg', code: 'PYG', decimalPlaces: 0 }),
        getRateToBase: jest.fn().mockResolvedValue(1),
      };

      const ledgerRepository = buildLedgerRepoMock({
        findAccountForUpdate: jest.fn(async (accountId: string, _userId: string) => {
          return new Account(
            accountId,
            userId,
            accountId === cashAccountId ? 'Banco' : 'Cuentas por Cobrar',
            'ASSET',
            'cur-pyg',
            null,
            'ACTIVE',
          );
        }),
        saveTransaction: jest.fn(async (tx: Transaction) => {
          const entries = tx.entries.map(
            (e, idx) =>
              new JournalEntry(
                `je-${idx + 1}`,
                e.accountId,
                e.entryType,
                e.amount,
                e.amountBase,
                e.rateAtDate,
              ),
          );
          return new Transaction(
            'tx-1',
            tx.userId,
            tx.accountingDate,
            tx.description,
            entries,
            tx.createdAt,
            tx.originModule,
            tx.originEntityId,
          );
        }),
      });

      const service = new SystemAccountService(
        buildTxManagerMock(),
        ledgerRepository,
        ensurePeriodMock as unknown as EnsurePeriodService,
        balanceUpdateMock as unknown as BalanceUpdateService,
        userCurrencyServiceMock as unknown as UserCurrencyService,
      );

      const res = await service.postDoubleEntry(userId, {
        accountingDate: '2026-08-15',
        description: 'Test balanced entry',
        debitAccountId: arAccountId,
        creditAccountId: cashAccountId,
        amountBase: 250000,
      });

      expect(res.debitEntry.entryType).toBe('DEBIT');
      expect(res.creditEntry.entryType).toBe('CREDIT');
      expect(res.debitEntry.amountBase).toBe(res.creditEntry.amountBase);
      expect(ensurePeriodMock.ensurePeriod).toHaveBeenCalledWith(userId, '2026-08');
      expect(balanceUpdateMock.updateBalances).toHaveBeenCalledWith(userId, '2026-08-15', [
        { accountId: arAccountId, debitDiff: 250000, creditDiff: 0 },
        { accountId: cashAccountId, debitDiff: 0, creditDiff: 250000 },
      ]);
    });

    it('rejects same-account double entry', async () => {
      const service = new SystemAccountService(
        buildTxManagerMock(),
        buildLedgerRepoMock(),
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        {
          getUserBaseCurrency: jest.fn().mockResolvedValue({ id: 'cur-pyg' }),
          getRateToBase: jest.fn().mockResolvedValue(1),
        } as unknown as UserCurrencyService,
      );

      await expect(
        service.postDoubleEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Asiento inválido',
          debitAccountId: arAccountId,
          creditAccountId: arAccountId,
          amountBase: 100,
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('rejects non-positive amountBase', async () => {
      const service = new SystemAccountService(
        buildTxManagerMock(),
        buildLedgerRepoMock(),
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        {
          getUserBaseCurrency: jest.fn().mockResolvedValue({ id: 'cur-pyg' }),
          getRateToBase: jest.fn().mockResolvedValue(1),
        } as unknown as UserCurrencyService,
      );

      await expect(
        service.postDoubleEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Monto inválido',
          debitAccountId: arAccountId,
          creditAccountId: cashAccountId,
          amountBase: 0,
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('throws EntityNotFoundException when an account does not exist and DomainValidationException when inactive', async () => {
      const ledgerRepository = buildLedgerRepoMock({
        findAccountForUpdate: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(
            new Account(arAccountId, userId, 'Inactiva', 'ASSET', 'cur-pyg', null, 'INACTIVE'),
          ),
      });

      const service = new SystemAccountService(
        buildTxManagerMock(),
        ledgerRepository,
        {
          ensurePeriod: jest.fn().mockResolvedValue({ id: 'p-1' }),
        } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        {
          getUserBaseCurrency: jest.fn().mockResolvedValue({ id: 'cur-pyg' }),
          getRateToBase: jest.fn().mockResolvedValue(1),
        } as unknown as UserCurrencyService,
      );

      await expect(
        service.postDoubleEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Falta cuenta',
          debitAccountId: arAccountId,
          creditAccountId: cashAccountId,
          amountBase: 100,
        }),
      ).rejects.toThrow(EntityNotFoundException);

      await expect(
        service.postDoubleEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Cuenta inactiva',
          debitAccountId: arAccountId,
          creditAccountId: cashAccountId,
          amountBase: 100,
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('converts foreign currency amountBase using rateToBase and honors entryOverrides', async () => {
      const ensurePeriodMock = { ensurePeriod: jest.fn().mockResolvedValue({ id: 'p-1' }) };
      const balanceUpdateMock = { updateBalances: jest.fn().mockResolvedValue(undefined) };
      const userCurrencyServiceMock = {
        getUserBaseCurrency: jest
          .fn()
          .mockResolvedValue({ id: 'cur-pyg', code: 'PYG', decimalPlaces: 0 }),
        getRateToBase: jest.fn().mockResolvedValue(7500),
      };

      const ledgerRepository = buildLedgerRepoMock({
        getCurrencyDecimalPlaces: jest.fn().mockResolvedValue(2),
        findAccountForUpdate: jest.fn(async (accountId: string, _userId: string) => {
          return new Account(
            accountId,
            userId,
            accountId === cashAccountId ? 'Banco USD' : 'CxC USD',
            'ASSET',
            'cur-usd',
            null,
            'ACTIVE',
          );
        }),
        saveTransaction: jest.fn(async (tx: Transaction) => tx),
      });

      const service = new SystemAccountService(
        buildTxManagerMock(),
        ledgerRepository,
        ensurePeriodMock as unknown as EnsurePeriodService,
        balanceUpdateMock as unknown as BalanceUpdateService,
        userCurrencyServiceMock as unknown as UserCurrencyService,
      );

      const res = await service.postDoubleEntry(userId, {
        accountingDate: '2026-08-15',
        description: 'FX entry',
        debitAccountId: arAccountId,
        creditAccountId: cashAccountId,
        amountBase: 750000,
        originModule: 'LOAN',
        originEntityId: 'loan-1',
        entryOverrides: {
          credit: { amount: 99.5, rateAtDate: 7537.68 },
        },
      });

      expect(res.debitEntry.amount).toBe(100);
      expect(res.debitEntry.rateAtDate).toBe(7500);
      expect(res.creditEntry.amount).toBe(99.5);
      expect(res.creditEntry.rateAtDate).toBeCloseTo(7537.68, 2);
      expect(res.transaction.originModule).toBe('LOAN');
      expect(res.transaction.originEntityId).toBe('loan-1');
    });
  });

  describe('getOrCreateSystemAccount', () => {
    it('returns existing active account without saving when flags already match', async () => {
      const existing = new Account(
        arAccountId,
        userId,
        'Cuentas por Cobrar',
        'ASSET',
        'cur-pyg',
        null,
        'ACTIVE',
        null,
        'ACCOUNTS_RECEIVABLE',
        false,
        true,
        'RECEIVABLE',
      );
      const ledgerRepository = buildLedgerRepoMock({
        findAccountBySystemRoleForUpdate: jest.fn().mockResolvedValue(existing),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        ledgerRepository,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { getUserBaseCurrency: jest.fn() } as unknown as UserCurrencyService,
      );

      const res = await service.getOrCreateSystemAccount(userId, 'ACCOUNTS_RECEIVABLE');
      expect(res).toBe(existing);
      expect(ledgerRepository.saveAccount).not.toHaveBeenCalled();
    });

    it('reactivates inactive existing account and upgrades missing control flags', async () => {
      const existing = new Account(
        arAccountId,
        userId,
        'CxC Antigua',
        'ASSET',
        'cur-pyg',
        null,
        'INACTIVE',
        null,
        'ACCOUNTS_RECEIVABLE',
        false,
        false,
        null,
      );
      const ledgerRepository = buildLedgerRepoMock({
        findAccountBySystemRoleForUpdate: jest.fn().mockResolvedValue(existing),
        saveAccount: jest.fn(async (acc) => acc),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        ledgerRepository,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { getUserBaseCurrency: jest.fn() } as unknown as UserCurrencyService,
      );

      const res = await service.getOrCreateSystemAccount(userId, 'ACCOUNTS_RECEIVABLE');
      expect(res.status).toBe('ACTIVE');
      expect(res.isControlAccount).toBe(true);
      expect(res.controlType).toBe('RECEIVABLE');
      expect(ledgerRepository.saveAccount).toHaveBeenCalledWith(existing);
    });

    it('throws DomainInternalException for unknown system role', async () => {
      const ledgerRepository = buildLedgerRepoMock({
        findAccountBySystemRoleForUpdate: jest.fn().mockResolvedValue(null),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        ledgerRepository,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { getUserBaseCurrency: jest.fn() } as unknown as UserCurrencyService,
      );

      await expect(
        service.getOrCreateSystemAccount(userId, 'UNKNOWN_ROLE' as never),
      ).rejects.toThrow(DomainInternalException);
    });

    it('adopts existing account matched by starter name for control and non-control roles', async () => {
      const existingPayable = new Account(
        'ap-1',
        userId,
        'Cuentas por Pagar',
        'LIABILITY',
        'cur-pyg',
        null,
        'INACTIVE',
      );
      const existingCapital = new Account(
        'cap-1',
        userId,
        'Capital',
        'EQUITY',
        'cur-pyg',
        null,
        'INACTIVE',
      );
      const ledgerRepository = buildLedgerRepoMock({
        findAccountBySystemRoleForUpdate: jest.fn().mockResolvedValue(null),
        findAccountByNameForUpdate: jest
          .fn()
          .mockResolvedValueOnce(existingPayable)
          .mockResolvedValueOnce(existingCapital),
        saveAccount: jest.fn(async (acc) => acc),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        ledgerRepository,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { getUserBaseCurrency: jest.fn() } as unknown as UserCurrencyService,
      );

      const ap = await service.getOrCreateSystemAccount(userId, 'ACCOUNTS_PAYABLE');
      expect(ap.systemRole).toBe('ACCOUNTS_PAYABLE');
      expect(ap.status).toBe('ACTIVE');
      expect(ap.isControlAccount).toBe(true);
      expect(ap.controlType).toBe('PAYABLE');

      const cap = await service.getOrCreateSystemAccount(userId, 'CAPITAL');
      expect(cap.systemRole).toBe('CAPITAL');
      expect(cap.isControlAccount).toBe(false);
      expect(cap.controlType).toBeNull();
    });

    it('creates a new starter account when missing by both role and name', async () => {
      const ledgerRepository = buildLedgerRepoMock({
        findAccountBySystemRoleForUpdate: jest.fn().mockResolvedValue(null),
        findAccountByNameForUpdate: jest.fn().mockResolvedValue(null),
        createAccount: jest.fn(async (payload) => payload as unknown as Account),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        ledgerRepository,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        {
          getUserBaseCurrency: jest.fn().mockResolvedValue({ id: 'cur-pyg' }),
        } as unknown as UserCurrencyService,
      );

      const createdCap = await service.getOrCreateSystemAccount(userId, 'CAPITAL');
      expect(createdCap.name).toBe('Capital');
      expect(createdCap.currencyId).toBe('cur-pyg');
      expect(createdCap.controlType).toBeNull();

      const createdAr = await service.getOrCreateSystemAccount(userId, 'ACCOUNTS_RECEIVABLE');
      expect(createdAr.isControlAccount).toBe(true);
      expect(createdAr.controlType).toBe('RECEIVABLE');
    });
  });

  describe('resolveUniqueAccountName', () => {
    it('returns default or trimmed base name when unique, excludes self, and appends numeric suffix on collision', async () => {
      const existing = [
        new Account('a-1', userId, 'Préstamo', 'LIABILITY', 'cur-pyg', null, 'ACTIVE'),
        new Account('a-2', userId, 'Préstamo (2)', 'LIABILITY', 'cur-pyg', null, 'ACTIVE'),
        new Account('a-3', userId, 'Auto', 'LIABILITY', 'cur-pyg', null, 'ACTIVE'),
      ];
      const service = new SystemAccountService(
        buildTxManagerMock(),
        buildLedgerRepoMock({ findAccountsByUser: jest.fn().mockResolvedValue(existing) }),
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { getUserBaseCurrency: jest.fn() } as unknown as UserCurrencyService,
      );

      expect(await service.resolveUniqueAccountName(userId, '   ')).toBe('Préstamo (3)');
      expect(await service.resolveUniqueAccountName(userId, 'Auto', 'a-3')).toBe('Auto');
      expect(await service.resolveUniqueAccountName(userId, 'Casa Nueva')).toBe('Casa Nueva');
    });
  });

  describe('postMultiEntry', () => {
    const buildDeps = () => ({
      ensurePeriod: { ensurePeriod: jest.fn().mockResolvedValue({ id: 'p-1' }) },
      balanceUpdate: { updateBalances: jest.fn().mockResolvedValue(undefined) },
      currencyService: {
        getUserBaseCurrency: jest.fn().mockResolvedValue({ id: 'cur-pyg' }),
        getRateToBase: jest.fn().mockResolvedValue(1),
      },
    });

    it('rejects fewer than 2 lines, non-positive amounts, missing or inactive accounts, and unbalanced entries', async () => {
      const deps = buildDeps();
      const repo = buildLedgerRepoMock({
        findAccountForUpdate: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(
            new Account('acc-1', userId, 'Inactiva', 'ASSET', 'cur-pyg', null, 'INACTIVE'),
          )
          .mockImplementation(
            async (id: string) => new Account(id, userId, id, 'ASSET', 'cur-pyg', null, 'ACTIVE'),
          ),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        repo,
        deps.ensurePeriod as unknown as EnsurePeriodService,
        deps.balanceUpdate as unknown as BalanceUpdateService,
        deps.currencyService as unknown as UserCurrencyService,
      );

      await expect(
        service.postMultiEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Too short',
          entries: [{ accountId: 'acc-1', entryType: 'DEBIT', amountBase: 100 }],
        }),
      ).rejects.toThrow(DomainValidationException);

      await expect(
        service.postMultiEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Zero line',
          entries: [
            { accountId: 'acc-1', entryType: 'DEBIT', amountBase: 100 },
            { accountId: 'acc-2', entryType: 'CREDIT', amountBase: 0 },
          ],
        }),
      ).rejects.toThrow(DomainValidationException);

      await expect(
        service.postMultiEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Missing account',
          entries: [
            { accountId: 'acc-1', entryType: 'DEBIT', amountBase: 100 },
            { accountId: 'acc-2', entryType: 'CREDIT', amountBase: 100 },
          ],
        }),
      ).rejects.toThrow(EntityNotFoundException);

      await expect(
        service.postMultiEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Inactive account',
          entries: [
            { accountId: 'acc-1', entryType: 'DEBIT', amountBase: 100 },
            { accountId: 'acc-2', entryType: 'CREDIT', amountBase: 100 },
          ],
        }),
      ).rejects.toThrow(DomainValidationException);

      await expect(
        service.postMultiEntry(userId, {
          accountingDate: '2026-08-15',
          description: 'Unbalanced',
          entries: [
            { accountId: 'acc-1', entryType: 'DEBIT', amountBase: 150 },
            { accountId: 'acc-2', entryType: 'CREDIT', amountBase: 100 },
          ],
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('locks unique accounts in sorted order, posts compound entry, and updates balances', async () => {
      const deps = buildDeps();
      const repo = buildLedgerRepoMock({
        findAccountForUpdate: jest.fn(
          async (id: string, _userId: string) =>
            new Account(id, userId, id, 'ASSET', 'cur-pyg', null, 'ACTIVE'),
        ),
        saveTransaction: jest.fn(async (tx: Transaction) => tx),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        repo,
        deps.ensurePeriod as unknown as EnsurePeriodService,
        deps.balanceUpdate as unknown as BalanceUpdateService,
        deps.currencyService as unknown as UserCurrencyService,
      );

      const res = await service.postMultiEntry(userId, {
        accountingDate: '2026-08-15',
        description: 'Compound payment',
        originModule: 'COMMITMENT',
        originEntityId: 'com-1',
        entries: [
          { accountId: 'acc-z', entryType: 'DEBIT', amountBase: 100 },
          { accountId: 'acc-a', entryType: 'DEBIT', amountBase: 50 },
          { accountId: 'acc-m', entryType: 'CREDIT', amountBase: 150 },
        ],
      });

      expect(res.entries).toHaveLength(3);
      expect(repo.findAccountForUpdate.mock.calls.slice(0, 3).map((c) => c[0])).toEqual([
        'acc-a',
        'acc-m',
        'acc-z',
      ]);
      expect(deps.balanceUpdate.updateBalances).toHaveBeenCalledWith(userId, '2026-08-15', [
        { accountId: 'acc-z', debitDiff: 100, creditDiff: 0 },
        { accountId: 'acc-a', debitDiff: 50, creditDiff: 0 },
        { accountId: 'acc-m', debitDiff: 0, creditDiff: 150 },
      ]);
    });
  });

  describe('rebuildTransactionEntries, deleteTransactionWithBalances & syncCommitmentInitialTransactionAmount', () => {
    it('throws EntityNotFoundException when rebuilding missing tx and DomainValidationException when unbalanced', async () => {
      const existingTx = new Transaction('tx-1', userId, '2026-08-10', 'Original', [
        new JournalEntry('e1', 'acc-1', 'DEBIT', 100, 100, 1),
        new JournalEntry('e2', 'acc-2', 'CREDIT', 100, 100, 1),
      ]);
      const repo = buildLedgerRepoMock({
        findTransactionById: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingTx),
        findAccountForUpdate: jest.fn(
          async (id: string, _userId: string) =>
            new Account(id, userId, id, 'ASSET', 'cur-pyg', null, 'ACTIVE'),
        ),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        repo,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        {
          getUserBaseCurrency: jest.fn().mockResolvedValue({ id: 'cur-pyg' }),
          getRateToBase: jest.fn().mockResolvedValue(1),
        } as unknown as UserCurrencyService,
      );

      await expect(
        service.rebuildTransactionEntries(userId, 'missing', [
          { accountId: 'acc-1', entryType: 'DEBIT', amountBase: 100 },
          { accountId: 'acc-2', entryType: 'CREDIT', amountBase: 100 },
        ]),
      ).rejects.toThrow(EntityNotFoundException);

      await expect(
        service.rebuildTransactionEntries(userId, 'tx-1', [
          { accountId: 'acc-1', entryType: 'DEBIT', amountBase: 120 },
          { accountId: 'acc-2', entryType: 'CREDIT', amountBase: 100 },
        ]),
      ).rejects.toThrow(DomainValidationException);
    });

    it('deletes transaction with balance reversal and no-ops when missing', async () => {
      const balanceUpdate = { updateBalances: jest.fn().mockResolvedValue(undefined) };
      const existingTx = new Transaction('tx-1', userId, '2026-08-10', 'To delete', [
        new JournalEntry('e1', 'acc-1', 'DEBIT', 200, 200, 1),
        new JournalEntry('e2', 'acc-2', 'CREDIT', 200, 200, 1),
      ]);
      const repo = buildLedgerRepoMock({
        findTransactionById: jest
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce(existingTx),
        deleteTransaction: jest.fn().mockResolvedValue(undefined),
      });
      const service = new SystemAccountService(
        buildTxManagerMock(),
        repo,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        balanceUpdate as unknown as BalanceUpdateService,
        { getUserBaseCurrency: jest.fn() } as unknown as UserCurrencyService,
      );

      await service.deleteTransactionWithBalances(userId, 'missing');
      expect(repo.deleteTransaction).not.toHaveBeenCalled();

      await service.deleteTransactionWithBalances(userId, 'tx-1');
      expect(balanceUpdate.updateBalances).toHaveBeenCalledWith(userId, '2026-08-10', [
        { accountId: 'acc-1', debitDiff: -200, creditDiff: 0 },
        { accountId: 'acc-2', debitDiff: 0, creditDiff: -200 },
      ]);
      expect(repo.deleteTransaction).toHaveBeenCalledWith('tx-1', userId);
    });

    it('syncs commitment initial tx amount for CATEGORY, CASH_TRANSFER, and CAPITAL_ADJUSTMENT origins', async () => {
      const existingTx = new Transaction('tx-c', userId, '2026-08-10', 'Init', [
        new JournalEntry('e1', 'ctrl-1', 'DEBIT', 100, 100, 1),
        new JournalEntry('e2', 'cat-1', 'CREDIT', 100, 100, 1),
      ]);
      const capitalAcc = new Account(
        'cap-1',
        userId,
        'Capital',
        'EQUITY',
        'cur-pyg',
        null,
        'ACTIVE',
        null,
        'CAPITAL',
      );
      const repo = buildLedgerRepoMock({
        findTransactionById: jest.fn().mockResolvedValue(existingTx),
        findAccountBySystemRoleForUpdate: jest.fn().mockResolvedValue(capitalAcc),
        findAccountForUpdate: jest.fn(
          async (id: string, _userId: string) =>
            new Account(id, userId, id, 'ASSET', 'cur-pyg', null, 'ACTIVE'),
        ),
        rebuildTransactionEntries: jest.fn(
          async (_uid, _txId, entries) =>
            new Transaction(
              existingTx.id,
              existingTx.userId,
              existingTx.accountingDate,
              existingTx.description,
              entries,
              existingTx.createdAt,
              existingTx.originModule,
              existingTx.originEntityId,
            ),
        ),
      });
      const balanceUpdate = { updateBalances: jest.fn().mockResolvedValue(undefined) };
      const service = new SystemAccountService(
        buildTxManagerMock(),
        repo,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        balanceUpdate as unknown as BalanceUpdateService,
        {
          getUserBaseCurrency: jest.fn().mockResolvedValue({ id: 'cur-pyg' }),
          getRateToBase: jest.fn().mockResolvedValue(1),
        } as unknown as UserCurrencyService,
      );

      await service.syncCommitmentInitialTransactionAmount(
        userId,
        {
          direction: 'INFLOW',
          originType: 'CATEGORY',
          controlAccountId: 'ctrl-1',
          categoryAccountId: 'cat-1',
          cashAccountId: null,
          initialTransactionId: 'tx-c',
        },
        300,
      );
      await service.syncCommitmentInitialTransactionAmount(
        userId,
        {
          direction: 'OUTFLOW',
          originType: 'CASH_TRANSFER',
          controlAccountId: 'ctrl-1',
          categoryAccountId: null,
          cashAccountId: 'cash-1',
          initialTransactionId: 'tx-c',
        },
        400,
      );
      await service.syncCommitmentInitialTransactionAmount(
        userId,
        {
          direction: 'INFLOW',
          originType: 'CAPITAL_ADJUSTMENT',
          controlAccountId: 'ctrl-1',
          categoryAccountId: null,
          cashAccountId: null,
          initialTransactionId: 'tx-c',
        },
        500,
      );

      const rebuildCalls = repo.rebuildTransactionEntries.mock.calls;
      expect(rebuildCalls).toHaveLength(3);
      expect(rebuildCalls[0][2].map((e) => [e.accountId, e.entryType, e.amountBase])).toEqual([
        ['ctrl-1', 'DEBIT', 300],
        ['cat-1', 'CREDIT', 300],
      ]);
      expect(rebuildCalls[1][2].map((e) => [e.accountId, e.entryType, e.amountBase])).toEqual([
        ['cash-1', 'DEBIT', 400],
        ['ctrl-1', 'CREDIT', 400],
      ]);
      expect(rebuildCalls[2][2].map((e) => [e.accountId, e.entryType, e.amountBase])).toEqual([
        ['ctrl-1', 'DEBIT', 500],
        ['cap-1', 'CREDIT', 500],
      ]);
    });
  });
});
