import { UserCurrencyService } from '@/currencies/application/services/user-currency.service';
import { CreateTransactionUseCase } from '@/ledger/application/use-cases/create-transaction.use-case';
import { DeleteTransactionUseCase } from '@/ledger/application/use-cases/delete-transaction.use-case';
import {
  assertAccountOperableForManualEntry,
  assertTransactionMutationAllowed,
} from '@/ledger/application/helpers/transaction-guards.helper';
import { UpdateTransactionUseCase } from '@/ledger/application/use-cases/update-transaction.use-case';
import { Account, Transaction } from '@/ledger/domain/models/ledger.model';
import { LedgerRepository } from '@/ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '@/periods/application/services/balance-update.service';
import { EnsurePeriodService } from '@/periods/application/services/ensure-period.service';
import { TransactionManager } from '@/shared/application/ports/transaction-manager.port';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';

describe('Ledger Transaction & Control Account Guards', () => {
  const userId = 'user-1';

  const buildLedgerRepoMock = (
    overrides: Partial<jest.Mocked<LedgerRepository>> = {},
  ): jest.Mocked<LedgerRepository> => ({
    saveTransaction: jest.fn(),
    findTransactionById: jest.fn(),
    deleteTransaction: jest.fn(),
    rebuildTransactionEntries: jest.fn(),
    findAccountForUpdate: jest.fn(),
    findAccountBySystemRoleForUpdate: jest.fn(),
    findAccountByNameForUpdate: jest.fn(),
    findAccountsByUser: jest.fn(),
    createAccount: jest.fn(),
    saveAccount: jest.fn(),
    getCurrencyDecimalPlaces: jest.fn().mockResolvedValue(2),
    hasSubledgerLink: jest.fn().mockResolvedValue(null),
    ...overrides,
  });

  describe('assertAccountOperableForManualEntry', () => {
    it('rejects control accounts (isControlAccount, ACCOUNTS_RECEIVABLE, ACCOUNTS_PAYABLE) and NET_INCOME', () => {
      expect(() =>
        assertAccountOperableForManualEntry(
          new Account(
            'a-1',
            userId,
            'Cuentas por Cobrar',
            'ASSET',
            'cur-1',
            null,
            'ACTIVE',
            null,
            'ACCOUNTS_RECEIVABLE',
            false,
            true,
          ),
        ),
      ).toThrow(DomainValidationException);

      expect(() =>
        assertAccountOperableForManualEntry(
          new Account(
            'a-2',
            userId,
            'Cuentas por Pagar',
            'LIABILITY',
            'cur-1',
            null,
            'ACTIVE',
            null,
            'ACCOUNTS_PAYABLE',
            false,
            false,
          ),
        ),
      ).toThrow(DomainValidationException);

      expect(() =>
        assertAccountOperableForManualEntry(
          new Account(
            'a-3',
            userId,
            'Préstamo Itaú',
            'LIABILITY',
            'cur-1',
            null,
            'ACTIVE',
            null,
            null,
            false,
            true,
          ),
        ),
      ).toThrow(DomainValidationException);

      expect(() =>
        assertAccountOperableForManualEntry(
          new Account(
            'a-4',
            userId,
            'Resultado del Ejercicio',
            'EQUITY',
            'cur-1',
            null,
            'ACTIVE',
            null,
            'NET_INCOME',
            false,
            false,
          ),
        ),
      ).toThrow(DomainValidationException);
    });

    it('allows normal active accounts and active CREDIT_CARD control accounts', () => {
      expect(() =>
        assertAccountOperableForManualEntry(
          new Account(
            'a-5',
            userId,
            'Banco Principal',
            'ASSET',
            'cur-1',
            null,
            'ACTIVE',
            null,
            null,
            true,
            false,
          ),
        ),
      ).not.toThrow();

      expect(() =>
        assertAccountOperableForManualEntry(
          new Account(
            'a-cc-1',
            userId,
            'Visa Itaú',
            'LIABILITY',
            'cur-1',
            null,
            'ACTIVE',
            null,
            null,
            false,
            true,
            'CREDIT_CARD',
          ),
        ),
      ).not.toThrow();
    });
  });

  describe('assertTransactionMutationAllowed', () => {
    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('blocks update and delete for controlled transactions', async () => {
      const repo = buildLedgerRepoMock();
      const tx = new Transaction(
        'tx-1',
        userId,
        '2026-11-16',
        'Compromiso',
        [],
        undefined,
        'COMMITMENT',
        'com-1',
      );

      await expect(assertTransactionMutationAllowed(repo, tx)).rejects.toThrow(
        DomainValidationException,
      );
    });

    it('allows mutation for MANUAL transactions without subledger links', async () => {
      const repo = buildLedgerRepoMock();
      const manualTx = new Transaction(
        'tx-manual',
        userId,
        '2026-11-16',
        'Manual',
        [],
        undefined,
        'MANUAL',
        null,
      );

      await expect(assertTransactionMutationAllowed(repo, manualTx)).resolves.toBeUndefined();
    });

    it('allows mutation for legacy BALANCE_ADJUSTMENT transactions without subledger links', async () => {
      const repo = buildLedgerRepoMock();
      const legacyAdjTx = new Transaction(
        'tx-legacy-adj',
        userId,
        '2026-11-16',
        'Ajuste de saldo legacy',
        [],
        undefined,
        'BALANCE_ADJUSTMENT',
        null,
      );

      await expect(assertTransactionMutationAllowed(repo, legacyAdjTx)).resolves.toBeUndefined();
    });

    it('blocks mutating legacy untagged transactions linked to commitments, loans, or credit cards', async () => {
      const legacyTx = new Transaction(
        'tx-legacy',
        userId,
        '2026-11-16',
        'Legacy',
        [],
        undefined,
        'MANUAL',
        null,
      );

      const repoWithCommitment = buildLedgerRepoMock({
        hasSubledgerLink: jest.fn().mockResolvedValue('COMMITMENT'),
      });
      await expect(assertTransactionMutationAllowed(repoWithCommitment, legacyTx)).rejects.toThrow(
        DomainValidationException,
      );

      const repoWithLoan = buildLedgerRepoMock({
        hasSubledgerLink: jest.fn().mockResolvedValue('LOAN'),
      });
      await expect(assertTransactionMutationAllowed(repoWithLoan, legacyTx)).rejects.toThrow(
        DomainValidationException,
      );

      const repoWithCard = buildLedgerRepoMock({
        hasSubledgerLink: jest.fn().mockResolvedValue('CREDIT_CARD'),
      });
      await expect(assertTransactionMutationAllowed(repoWithCard, legacyTx)).rejects.toThrow(
        DomainValidationException,
      );
    });

    it('allows editing and deleting MANUAL posted installment interest transactions when hasSubledgerLink returns null', async () => {
      const postedInterestTx = new Transaction(
        'tx-cc-interest',
        userId,
        '2026-11-24',
        'Interés cuota 1/3 · Notebook',
        [],
        undefined,
        'MANUAL',
        null,
      );
      const repo = buildLedgerRepoMock({
        hasSubledgerLink: jest.fn().mockResolvedValue(null),
      });
      await expect(
        assertTransactionMutationAllowed(repo, postedInterestTx),
      ).resolves.toBeUndefined();
    });
  });

  describe('UseCases integration with guards', () => {
    it('CreateTransactionUseCase rejects manual post to ACCOUNTS_RECEIVABLE', async () => {
      const repo = buildLedgerRepoMock({
        findAccountForUpdate: jest.fn(
          async (id: string, _userId: string) =>
            new Account(
              id,
              userId,
              'Cuentas por Cobrar',
              'ASSET',
              'cur-1',
              null,
              'ACTIVE',
              null,
              'ACCOUNTS_RECEIVABLE',
              false,
              true,
            ),
        ),
      });

      const txManager = {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager;

      const useCase = new CreateTransactionUseCase(
        txManager,
        repo,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        {
          getRateMapForUser: jest.fn().mockResolvedValue(new Map([['cur-1', 1]])),
        } as unknown as UserCurrencyService,
      );

      await expect(
        useCase.execute(userId, {
          accountingDate: '2026-11-16',
          description: 'Asiento directo indebido',
          entries: [
            { accountId: 'ar-1', entryType: 'DEBIT', amount: 100 },
            { accountId: 'cash-1', entryType: 'CREDIT', amount: 100 },
          ],
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('DeleteTransactionUseCase and UpdateTransactionUseCase reject COMMITMENT transactions', async () => {
      const controlledTx = new Transaction(
        'tx-com',
        userId,
        '2026-11-16',
        'Compromiso',
        [],
        undefined,
        'COMMITMENT',
        'com-1',
      );

      const repo = buildLedgerRepoMock({
        findTransactionById: jest.fn().mockResolvedValue(controlledTx),
      });
      const txManager = {
        runInTransaction: jest.fn((work: () => Promise<unknown>) => work()),
      } as unknown as TransactionManager;

      const deleteUc = new DeleteTransactionUseCase(txManager, repo, {
        updateBalances: jest.fn(),
      } as unknown as BalanceUpdateService);
      await expect(deleteUc.execute(userId, 'tx-com')).rejects.toThrow(DomainValidationException);

      const updateUc = new UpdateTransactionUseCase(
        txManager,
        repo,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        {
          getRateMapForUser: jest.fn().mockResolvedValue(new Map()),
        } as unknown as UserCurrencyService,
      );
      await expect(
        updateUc.execute(userId, 'tx-com', {
          accountingDate: '2026-11-16',
          description: 'Editado',
          entries: [
            { accountId: 'a-1', entryType: 'DEBIT', amount: 100 },
            { accountId: 'a-2', entryType: 'CREDIT', amount: 100 },
          ],
        }),
      ).rejects.toThrow(DomainValidationException);
    });
  });
});
