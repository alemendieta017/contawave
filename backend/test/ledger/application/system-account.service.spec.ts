import { UserCurrencyService } from '@/currencies/application/user-currency.service';
import { SystemAccountService } from '@/ledger/application/system-account.service';
import { Account, JournalEntry, Transaction } from '@/ledger/domain/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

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
  });
});
