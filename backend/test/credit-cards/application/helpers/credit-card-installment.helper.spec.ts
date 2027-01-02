import {
  assertInstallmentCapitalMatchesTotal,
  collectInstallmentPostedTxIds,
  resolveInterestExpenseAccountId,
  validateAscendingUniqueInstallmentPeriods,
  validateCreditCardChargeRules,
} from '@/credit-cards/application/helpers/credit-card-installment.helper';
import { Account } from '@/accounts/domain/models/account.model';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '@/shared/domain/exceptions/domain.exception';
import { createInMemoryCardHarness } from '../../helpers/credit-card-harness';

describe('credit-card-installment.helper', () => {
  describe('resolveInterestExpenseAccountId', () => {
    it('returns null when no account requested and not required', async () => {
      const h = createInMemoryCardHarness();
      const result = await resolveInterestExpenseAccountId({
        accountRepository: h.accountRepository,
        userCurrencyService: h.userCurrencyService,
        userId: h.userId,
        requestedAccountId: null,
        requireAccount: false,
      });
      expect(result).toBeNull();
    });

    it('returns valid operable EXPENSE account when requested', async () => {
      const h = createInMemoryCardHarness();
      const result = await resolveInterestExpenseAccountId({
        accountRepository: h.accountRepository,
        userCurrencyService: h.userCurrencyService,
        userId: h.userId,
        requestedAccountId: h.expAccId,
        requireAccount: true,
      });
      expect(result).toBe(h.expAccId);
    });

    it('rejects non-EXPENSE or inactive account when requested', async () => {
      const h = createInMemoryCardHarness();
      const cashAcc = await h.accountRepository.save(
        new Account(
          undefined,
          h.userId,
          'Caja Efectivo',
          'ASSET',
          h.pygId,
          null,
          'ACTIVE',
          true,
          null,
          null,
          false,
          null,
        ),
      );
      await expect(
        resolveInterestExpenseAccountId({
          accountRepository: h.accountRepository,
          userCurrencyService: h.userCurrencyService,
          userId: h.userId,
          requestedAccountId: cashAcc.id!,
          requireAccount: true,
        }),
      ).rejects.toThrow(DomainValidationException);
    });

    it('falls back to default interest expense account when required and omitted', async () => {
      const h = createInMemoryCardHarness();
      const result = await resolveInterestExpenseAccountId({
        accountRepository: h.accountRepository,
        userCurrencyService: h.userCurrencyService,
        userId: h.userId,
        requestedAccountId: null,
        requireAccount: true,
      });
      expect(result).toBeTruthy();
      expect(h.accounts.get(result!)?.type).toBe('EXPENSE');
    });
  });

  describe('validateAscendingUniqueInstallmentPeriods', () => {
    it('accepts strictly ascending unique periods', () => {
      expect(() =>
        validateAscendingUniqueInstallmentPeriods([
          { targetStatementPeriod: '2026-12' },
          { targetStatementPeriod: '2027-01' },
          { targetStatementPeriod: '2027-02' },
        ]),
      ).not.toThrow();
    });

    it('throws on duplicate periods', () => {
      expect(() =>
        validateAscendingUniqueInstallmentPeriods([
          { targetStatementPeriod: '2027-01' },
          { targetStatementPeriod: '2027-01' },
        ]),
      ).toThrow(DomainValidationException);
    });

    it('throws on descending periods', () => {
      expect(() =>
        validateAscendingUniqueInstallmentPeriods([
          { targetStatementPeriod: '2027-02' },
          { targetStatementPeriod: '2027-01' },
        ]),
      ).toThrow(DomainValidationException);
    });
  });

  describe('assertInstallmentCapitalMatchesTotal', () => {
    it('returns sum when capital matches total within tolerance', () => {
      const sum = assertInstallmentCapitalMatchesTotal(
        [{ principalAmount: 333.33 }, { principalAmount: 666.67 }],
        1000,
        2,
      );
      expect(sum).toBe(1000);
    });

    it('throws when sum differs from expected total', () => {
      expect(() =>
        assertInstallmentCapitalMatchesTotal(
          [{ principalAmount: 300 }, { principalAmount: 600 }],
          1000,
          0,
        ),
      ).toThrow(DomainValidationException);
    });
  });

  describe('validateCreditCardChargeRules', () => {
    it('returns validated rules for active expense accounts', async () => {
      const h = createInMemoryCardHarness();
      const result = await validateCreditCardChargeRules(h.accountRepository, h.userId, [
        {
          clientKey: 'seg',
          name: 'Seguro',
          kind: 'fixed',
          value: 25000,
          included: true,
          expenseAccountId: h.expAccId,
        },
      ]);
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({
        clientKey: 'seg',
        name: 'Seguro',
        expenseAccountId: h.expAccId,
        sortOrder: 0,
      });
    });

    it('throws EntityNotFoundException when expense account does not exist', async () => {
      const h = createInMemoryCardHarness();
      await expect(
        validateCreditCardChargeRules(h.accountRepository, h.userId, [
          {
            clientKey: 'seg',
            name: 'Seguro',
            expenseAccountId: '00000000-0000-4000-8000-000000000001',
          },
        ]),
      ).rejects.toThrow(EntityNotFoundException);
    });

    it('throws DomainValidationException when account is inactive or non-expense', async () => {
      const h = createInMemoryCardHarness();
      const inactive = await h.accountRepository.save(
        new Account(
          undefined,
          h.userId,
          'Inactiva',
          'EXPENSE',
          h.pygId,
          null,
          'INACTIVE',
          false,
          null,
          null,
          false,
          null,
        ),
      );
      await expect(
        validateCreditCardChargeRules(h.accountRepository, h.userId, [
          { clientKey: 'a', name: 'A', expenseAccountId: inactive.id! },
        ]),
      ).rejects.toThrow(DomainValidationException);

      await expect(
        validateCreditCardChargeRules(h.accountRepository, h.userId, [
          { clientKey: 'b', name: 'B', expenseAccountId: h.bankAccId },
        ]),
      ).rejects.toThrow(DomainValidationException);
    });
  });

  describe('collectInstallmentPostedTxIds', () => {
    it('collects interestTransactionId and all charge transaction IDs', () => {
      expect(
        collectInstallmentPostedTxIds({
          interestTransactionId: 'tx-int',
          chargesTransactionIdsJson: { seg: 'tx-seg', iva: 'tx-iva', empty: '' },
        }),
      ).toEqual(['tx-int', 'tx-seg', 'tx-iva']);
      expect(
        collectInstallmentPostedTxIds({
          interestTransactionId: null,
          chargesTransactionIdsJson: null,
        }),
      ).toEqual([]);
    });
  });
});
