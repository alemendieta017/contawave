import { BadRequestException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CommitmentEntity } from '../../infrastructure/database/entities/commitment.entity';
import { CommitmentSettlementEntity } from '../../infrastructure/database/entities/commitment-settlement.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { BalanceUpdateService } from '../periods/balance-update.service';
import { EnsurePeriodService } from '../periods/ensure-period.service';
import { CreateTransactionUseCase } from './create-transaction.use-case';
import { DeleteTransactionUseCase } from './delete-transaction.use-case';
import {
  assertAccountOperableForManualEntry,
  assertTransactionMutationAllowed,
} from './transaction-guards';
import { UpdateTransactionUseCase } from './update-transaction.use-case';

describe('Ledger Transaction & Control Account Guards', () => {
  const userId = 'user-1';

  describe('assertAccountOperableForManualEntry', () => {
    it('rejects control accounts (isControlAccount, ACCOUNTS_RECEIVABLE, ACCOUNTS_PAYABLE) and NET_INCOME', () => {
      expect(() =>
        assertAccountOperableForManualEntry({
          id: 'a-1',
          name: 'Cuentas por Cobrar',
          status: 'ACTIVE',
          systemRole: 'ACCOUNTS_RECEIVABLE',
          isControlAccount: true,
        } as AccountEntity),
      ).toThrow(BadRequestException);

      expect(() =>
        assertAccountOperableForManualEntry({
          id: 'a-2',
          name: 'Cuentas por Pagar',
          status: 'ACTIVE',
          systemRole: 'ACCOUNTS_PAYABLE',
          isControlAccount: false,
        } as AccountEntity),
      ).toThrow(BadRequestException);

      expect(() =>
        assertAccountOperableForManualEntry({
          id: 'a-3',
          name: 'Préstamo Itaú',
          status: 'ACTIVE',
          systemRole: null,
          isControlAccount: true,
        } as AccountEntity),
      ).toThrow(BadRequestException);

      expect(() =>
        assertAccountOperableForManualEntry({
          id: 'a-4',
          name: 'Resultado del Ejercicio',
          status: 'ACTIVE',
          systemRole: 'NET_INCOME',
          isControlAccount: false,
        } as AccountEntity),
      ).toThrow(BadRequestException);
    });

    it('allows normal active accounts and active CREDIT_CARD control accounts', () => {
      expect(() =>
        assertAccountOperableForManualEntry({
          id: 'a-5',
          name: 'Banco Principal',
          status: 'ACTIVE',
          systemRole: null,
          isControlAccount: false,
        } as AccountEntity),
      ).not.toThrow();

      expect(() =>
        assertAccountOperableForManualEntry({
          id: 'a-cc-1',
          name: 'Visa Itaú',
          type: 'LIABILITY',
          status: 'ACTIVE',
          systemRole: null,
          isControlAccount: true,
          controlType: 'CREDIT_CARD',
        } as AccountEntity),
      ).not.toThrow();
    });
  });

  describe('assertTransactionMutationAllowed', () => {
    const emptyEm = {
      findOne: jest.fn().mockResolvedValue(null),
    } as unknown as EntityManager;

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('blocks update and delete for controlled transactions', async () => {
      const tx = {
        id: 'tx-1',
        originModule: 'COMMITMENT',
        originEntityId: 'com-1',
      } as unknown as TransactionEntity;

      await expect(assertTransactionMutationAllowed(emptyEm, tx)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('allows mutation for MANUAL transactions without subledger links', async () => {
      const manualTx = {
        id: 'tx-manual',
        originModule: 'MANUAL',
        originEntityId: null,
      } as unknown as TransactionEntity;

      await expect(assertTransactionMutationAllowed(emptyEm, manualTx)).resolves.toBeUndefined();
    });

    it('blocks mutating legacy untagged transactions linked to commitments or settlements', async () => {
      const legacyTx = {
        id: 'tx-legacy',
        originModule: 'MANUAL',
      } as unknown as TransactionEntity;

      const emWithCommitment = {
        findOne: jest.fn(async (entity: any) => {
          if (entity === CommitmentEntity) {
            return { id: 'com-legacy', initialTransactionId: 'tx-legacy' };
          }
          return null;
        }),
      } as unknown as EntityManager;

      await expect(assertTransactionMutationAllowed(emWithCommitment, legacyTx)).rejects.toThrow(
        BadRequestException,
      );

      const emWithSettlement = {
        findOne: jest.fn(async (entity: any) => {
          if (entity === CommitmentSettlementEntity) {
            return { id: 'set-legacy', transactionId: 'tx-legacy' };
          }
          return null;
        }),
      } as unknown as EntityManager;

      await expect(assertTransactionMutationAllowed(emWithSettlement, legacyTx)).rejects.toThrow(
        BadRequestException,
      );

      const emWithCardPlan = {
        findOne: jest.fn(async (entity: any) => {
          if (entity === CreditCardInstallmentPlanEntity) {
            return { id: 'plan-1', purchaseTransactionId: 'tx-legacy' };
          }
          return null;
        }),
      } as unknown as EntityManager;

      await expect(assertTransactionMutationAllowed(emWithCardPlan, legacyTx)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('UseCases integration with guards', () => {
    it('CreateTransactionUseCase rejects manual post to ACCOUNTS_RECEIVABLE', async () => {
      const emMock: any = {
        findOne: jest.fn(async (entity: any, opts: any) => {
          if (entity === AccountEntity) {
            return {
              id: opts.where.id,
              userId,
              name: 'Cuentas por Cobrar',
              status: 'ACTIVE',
              systemRole: 'ACCOUNTS_RECEIVABLE',
              isControlAccount: true,
              currencyId: 'cur-1',
            };
          }
          return { id: 'cur-1', rateToBase: 1 };
        }),
      };

      const useCase = new CreateTransactionUseCase(
        {} as any,
        {} as any,
        {} as any,
        { transaction: (_iso: any, cb: any) => cb(emMock) } as unknown as DataSource,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { getRateMapForUser: jest.fn().mockResolvedValue(new Map([['cur-1', 1]])) } as any,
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
      ).rejects.toThrow(BadRequestException);
    });

    it('DeleteTransactionUseCase and UpdateTransactionUseCase reject COMMITMENT transactions', async () => {
      const controlledTx = {
        id: 'tx-com',
        userId,
        accountingDate: '2026-11-16',
        description: 'Compromiso',
        originModule: 'COMMITMENT',
        originEntityId: 'com-1',
        entries: [],
      };

      const emMock: any = {
        findOne: jest.fn(async (entity: any) => {
          if (entity === TransactionEntity) return controlledTx;
          return null;
        }),
      };
      const dsMock = { transaction: (_iso: any, cb: any) => cb(emMock) } as unknown as DataSource;

      const deleteUc = new DeleteTransactionUseCase({} as any, dsMock, {
        updateBalances: jest.fn(),
      } as unknown as BalanceUpdateService);
      await expect(deleteUc.execute(userId, 'tx-com')).rejects.toThrow(BadRequestException);

      const updateUc = new UpdateTransactionUseCase(
        {} as any,
        {} as any,
        {} as any,
        dsMock,
        { updateBalances: jest.fn() } as unknown as BalanceUpdateService,
        { ensurePeriod: jest.fn() } as unknown as EnsurePeriodService,
        { getRateMapForUser: jest.fn().mockResolvedValue(new Map()) } as any,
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
      ).rejects.toThrow(BadRequestException);
    });
  });
});
