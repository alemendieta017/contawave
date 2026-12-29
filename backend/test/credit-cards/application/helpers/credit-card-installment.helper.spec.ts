import {
  assertInstallmentCapitalMatchesTotal,
  resolveInterestExpenseAccountId,
  validateAscendingUniqueInstallmentPeriods,
} from '@/credit-cards/application/helpers/credit-card-installment.helper';
import { Account } from '@/accounts/domain/models/account.model';
import { DomainValidationException } from '@/shared/domain/exceptions/domain.exception';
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
});
