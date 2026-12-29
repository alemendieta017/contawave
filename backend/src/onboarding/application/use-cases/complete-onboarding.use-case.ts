import { Injectable } from '@nestjs/common';
import {
  AccountStatus,
  AccountType,
  AuthErrorCode,
  CompleteOnboardingRequest,
  CompleteOnboardingRequestSchema,
  CompleteOnboardingResponse,
  CREDIT_CARD_BALANCE_TOLERANCE,
  CreditCardCounterpartTypeSchema,
  CreditCardOpeningModeSchema,
  DEFAULT_STARTER_ACCOUNTS,
  JournalEntryRequestSchema,
  ONBOARDING_DEFAULT_CATEGORIES,
  resolveTodayIso,
  roundCreditCardMoney,
  SystemRoleSchema,
  TransactionOriginModuleSchema,
} from '@sistema-contable/shared';
import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { mapUserToProfile } from '../../../auth/application/mappers/user-profile.mapper';
import { UserRepository } from '../../../auth/domain/repositories/user.repository';
import { CreateCreditCardUseCase } from '../../../credit-cards/application/use-cases/create-credit-card.use-case';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { Currency } from '../../../currencies/domain/models/currency.model';
import { CurrencyRepository } from '../../../currencies/domain/repositories/currency.repository';
import { JournalEntry, Transaction } from '../../../ledger/domain/models/ledger.model';
import { LedgerRepository } from '../../../ledger/domain/repositories/ledger.repository';
import { BalanceUpdateService } from '../../../periods/application/services/balance-update.service';
import { EnsurePeriodService } from '../../../periods/application/services/ensure-period.service';
import { seedYearPeriodsAndBudgets } from '../../../periods/application/helpers/period-seeding.helper';
import { PeriodBalanceQueryPort } from '../../../periods/application/ports/period-balance-query.port';
import { PeriodRepository } from '../../../periods/domain/repositories/period.repository';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainConflictException,
  DomainInternalException,
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { OnboardingLedgerPort } from '../ports/onboarding-ledger.port';

const BASE_CURRENCY_DECIMALS = 4;

interface OpeningDebitLine {
  account: Account;
  amount: number;
  amountBase: number;
  rateAtDate: number;
}

function assertNoDuplicateNames(items: ReadonlyArray<{ name: string }>, label: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    const normalized = item.name.trim().toLowerCase();
    if (seen.has(normalized)) {
      throw new DomainValidationException(`Los nombres de las ${label} no pueden repetirse.`);
    }
    seen.add(normalized);
  }
}

@Injectable()
export class CompleteOnboardingUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly onboardingLedgerPort: OnboardingLedgerPort,
    private readonly userRepository: UserRepository,
    private readonly currencyRepository: CurrencyRepository,
    private readonly accountRepository: AccountRepository,
    private readonly ledgerRepository: LedgerRepository,
    private readonly periodRepository: PeriodRepository,
    private readonly periodBalanceQuery: PeriodBalanceQueryPort,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly createCreditCardUseCase: CreateCreditCardUseCase,
  ) {}

  async execute(
    userId: string,
    dto: CompleteOnboardingRequest,
    timezoneOffset?: number,
  ): Promise<CompleteOnboardingResponse> {
    const parsed = CompleteOnboardingRequestSchema.parse(dto);
    const today = resolveTodayIso(timezoneOffset);
    const currentYear = Number(today.substring(0, 4));

    return this.txManager.runInTransaction(
      async () => {
        // 1. Lock User row
        const user = await this.onboardingLedgerPort.findUserForUpdate(userId);
        if (!user) {
          throw new EntityNotFoundException('Usuario no encontrado');
        }

        // 2. Reject replay when already onboarded
        if (user.isOnboarded === true) {
          throw new DomainConflictException(
            'El onboarding ya fue completado.',
            AuthErrorCode.ONBOARDING_ALREADY_COMPLETED,
          );
        }

        // 3 & 4. Validate currencies and unique liquid account & card names
        const { baseCurrency, currencyMap } = await this.validateAndLoadCurrencies(parsed);

        // 5. Persist user.baseCurrencyId immediately so UserCurrencyService resolves it
        user.baseCurrencyId = baseCurrency.id;
        await this.userRepository.save(user);

        // 6. Provision/sync DEFAULT_STARTER_ACCOUNTS (preserving CAPITAL)
        const capitalAccount = await this.syncStarterAccounts(userId, baseCurrency.id);

        // 7. Silently create ONBOARDING_DEFAULT_CATEGORIES
        await this.seedDefaultCategories(userId, baseCurrency.id);

        // 8. Idempotently ensure 12 monthly periods + 12 empty 1:1 budgets for today's UTC year
        await seedYearPeriodsAndBudgets(
          this.periodRepository,
          this.periodBalanceQuery,
          userId,
          currentYear,
        );

        // 9 & 10. Create liquid accounts and post ONE balanced compound opening entry if any balance > 0
        const { accountsCreated, openingTransactionId, totalInitialAssetsBase } =
          await this.createLiquidAccountsAndOpeningEntry(
            userId,
            today,
            parsed.accounts,
            capitalAccount.id!,
            currencyMap,
          );

        // 11. Optionally create credit cards inside the same transaction
        let initialLiabilitiesBase = 0;
        const creditCards = parsed.creditCards || [];
        for (const card of creditCards) {
          const cardCurrency = currencyMap.get(card.currencyId);
          const cardDecimals = cardCurrency?.decimalPlaces ?? 2;
          const normalizedOpeningBalance = roundCreditCardMoney(
            card.openingBalance ?? 0,
            cardDecimals,
          );
          const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);

          await this.createCreditCardUseCase.createCard(
            userId,
            {
              name: card.name,
              currencyId: card.currencyId,
              defaultClosingDay: card.defaultClosingDay,
              defaultDueDay: card.defaultDueDay,
              nextClosingDate: card.nextClosingDate,
              nextDueDate: card.nextDueDate,
              creditLimit: card.creditLimit ?? null,
              openingMode:
                normalizedOpeningBalance > 0 || (card.preexistingInstallments?.length ?? 0) > 0
                  ? CreditCardOpeningModeSchema.enum.EXISTING
                  : CreditCardOpeningModeSchema.enum.NEW,
              openingBalance: normalizedOpeningBalance,
              counterpartType: CreditCardCounterpartTypeSchema.enum.CAPITAL_ADJUSTMENT,
              counterpartAccountId: null,
              preexistingInstallments: card.preexistingInstallments ?? [],
            },
            timezoneOffset,
          );

          initialLiabilitiesBase += roundCreditCardMoney(
            normalizedOpeningBalance * rateToBase,
            BASE_CURRENCY_DECIMALS,
          );
        }

        // 12. Mark user as onboarded
        user.isOnboarded = true;
        const savedUser = await this.userRepository.save(user);

        // 13 & 14. Compute Net Worth summary and return CompleteOnboardingResponse
        const initialAssets = roundCreditCardMoney(totalInitialAssetsBase, BASE_CURRENCY_DECIMALS);
        const initialLiabilities = roundCreditCardMoney(
          initialLiabilitiesBase,
          BASE_CURRENCY_DECIMALS,
        );
        const initialNetWorth = roundCreditCardMoney(
          initialAssets - initialLiabilities,
          BASE_CURRENCY_DECIMALS,
        );

        return {
          success: true,
          initialAssets,
          initialLiabilities,
          initialNetWorth,
          openingTransactionId,
          accountsCreated,
          creditCardsCreated: creditCards.length,
          user: mapUserToProfile(savedUser, baseCurrency),
        };
      },
      { isolation: 'SERIALIZABLE' },
    );
  }

  private async validateAndLoadCurrencies(
    dto: CompleteOnboardingRequest,
  ): Promise<{ baseCurrency: Currency; currencyMap: Map<string, Currency> }> {
    const baseCurrency = await this.currencyRepository.findById(dto.baseCurrencyId);
    if (!baseCurrency) {
      throw new DomainValidationException('Moneda principal inválida.');
    }

    assertNoDuplicateNames(dto.accounts, 'cuentas');
    assertNoDuplicateNames(dto.creditCards || [], 'tarjetas');

    const currencyMap = new Map<string, Currency>([[baseCurrency.id, baseCurrency]]);

    const extraCurrencyIds = Array.from(
      new Set([
        ...dto.accounts.map((a) => a.currencyId),
        ...(dto.creditCards || []).map((c) => c.currencyId),
      ]),
    ).filter((id) => id !== baseCurrency.id);

    if (extraCurrencyIds.length > 0) {
      const foundCurrencies = await Promise.all(
        extraCurrencyIds.map((id) => this.currencyRepository.findById(id)),
      );
      for (const curr of foundCurrencies) {
        if (curr) {
          currencyMap.set(curr.id, curr);
        }
      }
      for (const requestedId of extraCurrencyIds) {
        if (!currencyMap.has(requestedId)) {
          throw new DomainValidationException('Moneda de cuenta o tarjeta inválida.');
        }
      }
    }

    return { baseCurrency, currencyMap };
  }

  private async syncStarterAccounts(userId: string, baseCurrencyId: string): Promise<Account> {
    const existingAccounts = (await this.accountRepository.findByUser(userId, 'ALL')) || [];
    let capitalAccount: Account | null = null;

    for (const def of DEFAULT_STARTER_ACCOUNTS) {
      const saved = await this.upsertStarterAccount(userId, baseCurrencyId, existingAccounts, def);
      if (def.systemRole === SystemRoleSchema.enum.CAPITAL) {
        capitalAccount = saved;
      }
    }

    if (!capitalAccount) {
      throw new DomainInternalException('No se pudo provisionar la cuenta Capital');
    }

    return capitalAccount;
  }

  private async upsertStarterAccount(
    userId: string,
    baseCurrencyId: string,
    existingAccounts: Account[],
    def: (typeof DEFAULT_STARTER_ACCOUNTS)[number],
  ): Promise<Account> {
    const normalizedDefName = def.name.trim().toLowerCase();
    const existing = existingAccounts.find(
      (acc) =>
        (def.systemRole && acc.systemRole === def.systemRole) ||
        acc.name.trim().toLowerCase() === normalizedDefName,
    );

    if (existing) {
      const hasEntries = existing.id
        ? (await this.accountRepository.countJournalEntries(existing.id)) > 0
        : false;

      return this.accountRepository.save(
        new Account(
          existing.id,
          existing.userId,
          existing.name,
          existing.type,
          hasEntries ? existing.currencyId : baseCurrencyId,
          existing.parentId,
          AccountStatus.ACTIVE,
          existing.isCashOrBank,
          existing.metadata,
          def.systemRole && !existing.systemRole ? def.systemRole : existing.systemRole,
          def.isControlAccount ? true : existing.isControlAccount,
          def.isControlAccount ? def.controlType || null : existing.controlType,
        ),
      );
    }

    return this.accountRepository.save(
      new Account(
        undefined,
        userId,
        def.name,
        def.type,
        baseCurrencyId,
        null,
        AccountStatus.ACTIVE,
        !!def.isCashOrBank,
        null,
        def.systemRole || null,
        !!def.isControlAccount,
        def.controlType || null,
      ),
    );
  }

  private async seedDefaultCategories(userId: string, baseCurrencyId: string): Promise<void> {
    const existingAccounts = (await this.accountRepository.findByUser(userId, 'ALL')) || [];
    const existingByNameType = new Set(
      existingAccounts.map((a) => `${a.name.trim().toLowerCase()}::${a.type}`),
    );
    const existingByName = new Set(existingAccounts.map((a) => a.name.trim().toLowerCase()));

    const categoriesToCreate: Account[] = [];
    for (const cat of ONBOARDING_DEFAULT_CATEGORIES) {
      const normalizedName = cat.name.trim().toLowerCase();
      const key = `${normalizedName}::${cat.type}`;
      if (!existingByNameType.has(key) && !existingByName.has(normalizedName)) {
        categoriesToCreate.push(
          new Account(
            undefined,
            userId,
            cat.name,
            cat.type,
            baseCurrencyId,
            null,
            AccountStatus.ACTIVE,
            false,
            null,
            null,
            false,
            null,
          ),
        );
        existingByNameType.add(key);
        existingByName.add(normalizedName);
      }
    }

    if (categoriesToCreate.length > 0) {
      await this.onboardingLedgerPort.saveAccounts(categoriesToCreate);
    }
  }

  private async createLiquidAccountsAndOpeningEntry(
    userId: string,
    today: string,
    accountsInput: CompleteOnboardingRequest['accounts'],
    capitalAccountId: string,
    currencyMap: Map<string, Currency>,
  ): Promise<{
    accountsCreated: number;
    openingTransactionId: string | null;
    totalInitialAssetsBase: number;
  }> {
    const existingAccounts = (await this.accountRepository.findByUser(userId, 'ALL')) || [];
    const existingNames = new Set(existingAccounts.map((a) => a.name.trim().toLowerCase()));

    const debitLines: OpeningDebitLine[] = [];
    let accountsCreated = 0;

    for (const acc of accountsInput) {
      const trimmedName = acc.name.trim();
      if (existingNames.has(trimmedName.toLowerCase())) {
        throw new DomainValidationException(
          `El nombre de cuenta "${trimmedName}" ya existe o está reservado.`,
        );
      }
      existingNames.add(trimmedName.toLowerCase());

      const savedAccount = await this.accountRepository.save(
        new Account(
          undefined,
          userId,
          trimmedName,
          AccountType.ASSET,
          acc.currencyId,
          null,
          AccountStatus.ACTIVE,
          true,
          null,
          null,
          false,
          null,
        ),
      );
      accountsCreated += 1;

      const accCurrency = currencyMap.get(acc.currencyId);
      const nativeDecimals = accCurrency?.decimalPlaces ?? 2;
      const normalizedBalance = roundCreditCardMoney(acc.initialBalance, nativeDecimals);

      if (normalizedBalance > 0) {
        const rateAtDate = await this.userCurrencyService.getRateToBase(userId, acc.currencyId);
        const amountBase = roundCreditCardMoney(
          normalizedBalance * rateAtDate,
          BASE_CURRENCY_DECIMALS,
        );
        if (amountBase > 0) {
          debitLines.push({
            account: savedAccount,
            amount: normalizedBalance,
            amountBase,
            rateAtDate,
          });
        }
      }
    }

    if (debitLines.length === 0) {
      return {
        accountsCreated,
        openingTransactionId: null,
        totalInitialAssetsBase: 0,
      };
    }

    const totalInitialAssetsBase = roundCreditCardMoney(
      debitLines.reduce((sum, item) => sum + item.amountBase, 0),
      BASE_CURRENCY_DECIMALS,
    );

    await this.ensurePeriodService.ensurePeriod(userId, today.substring(0, 7));

    const debitEntryType = JournalEntryRequestSchema.shape.entryType.enum.DEBIT;
    const creditEntryType = JournalEntryRequestSchema.shape.entryType.enum.CREDIT;

    const journalEntries: JournalEntry[] = [
      ...debitLines.map(
        (line) =>
          new JournalEntry(
            undefined,
            line.account.id!,
            debitEntryType,
            line.amount,
            line.amountBase,
            line.rateAtDate,
          ),
      ),
      new JournalEntry(
        undefined,
        capitalAccountId,
        creditEntryType,
        totalInitialAssetsBase,
        totalInitialAssetsBase,
        1,
      ),
    ];

    const debitsBase = journalEntries
      .filter((entry) => entry.entryType === debitEntryType)
      .reduce((sum, entry) => sum + Number(entry.amountBase), 0);
    const creditsBase = journalEntries
      .filter((entry) => entry.entryType === creditEntryType)
      .reduce((sum, entry) => sum + Number(entry.amountBase), 0);

    if (Math.abs(debitsBase - creditsBase) >= CREDIT_CARD_BALANCE_TOLERANCE) {
      throw new DomainValidationException('El asiento de apertura no balancea entre Debe y Haber.');
    }

    const openingTx = await this.ledgerRepository.saveTransaction(
      new Transaction(
        undefined,
        userId,
        today,
        'Saldos iniciales de onboarding',
        journalEntries,
        undefined,
        TransactionOriginModuleSchema.enum.MANUAL,
        null,
      ),
    );

    const balanceDeltas = [
      ...debitLines.map((line) => ({
        accountId: line.account.id!,
        debitDiff: line.amountBase,
        creditDiff: 0,
      })),
      {
        accountId: capitalAccountId,
        debitDiff: 0,
        creditDiff: totalInitialAssetsBase,
      },
    ];

    await this.balanceUpdateService.updateBalances(userId, today, balanceDeltas);

    return {
      accountsCreated,
      openingTransactionId: openingTx.id ?? null,
      totalInitialAssetsBase,
    };
  }
}
