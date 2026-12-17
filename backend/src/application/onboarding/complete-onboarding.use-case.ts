import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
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
  roundCreditCardMoney,
  SystemRoleSchema,
  TransactionOriginModuleSchema,
} from '@sistema-contable/shared';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { JournalEntryEntity } from '../../infrastructure/database/entities/journal-entry.entity';
import { mapUserEntityToProfile } from '../../infrastructure/auth/user-profile.mapper';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { EnsurePeriodService } from '../periods/ensure-period.service';
import { BalanceUpdateService } from '../periods/balance-update.service';
import { seedYearPeriodsAndBudgets } from '../periods/period-seeding.helper';
import { CreateCreditCardUseCase } from '../credit-cards/create-credit-card.use-case';

const BASE_CURRENCY_DECIMALS = 4;

interface OpeningDebitLine {
  account: AccountEntity;
  amount: number;
  amountBase: number;
  rateAtDate: number;
}

function assertNoDuplicateNames(items: ReadonlyArray<{ name: string }>, label: string): void {
  const seen = new Set<string>();
  for (const item of items) {
    const normalized = item.name.trim().toLowerCase();
    if (seen.has(normalized)) {
      throw new BadRequestException(`Los nombres de las ${label} no pueden repetirse.`);
    }
    seen.add(normalized);
  }
}

@Injectable()
export class CompleteOnboardingUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly ensurePeriodService: EnsurePeriodService,
    private readonly balanceUpdateService: BalanceUpdateService,
    private readonly createCreditCardUseCase: CreateCreditCardUseCase,
  ) {}

  async execute(
    userId: string,
    dto: CompleteOnboardingRequest,
  ): Promise<CompleteOnboardingResponse> {
    const parsed = CompleteOnboardingRequestSchema.parse(dto);
    const today = new Date().toISOString().substring(0, 10);
    const currentYear = Number(today.substring(0, 4));

    return this.dataSource.transaction('SERIALIZABLE', async (em) => {
      // 1. Lock UserEntity row
      const user = await em.findOne(UserEntity, {
        where: { id: userId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!user) {
        throw new NotFoundException('Usuario no encontrado');
      }

      // 2. Reject replay when already onboarded
      if (user.isOnboarded === true) {
        throw new ConflictException({
          code: AuthErrorCode.ONBOARDING_ALREADY_COMPLETED,
          message: 'El onboarding ya fue completado.',
        });
      }

      // 3 & 4. Validate currencies and unique liquid account & card names
      const { baseCurrency, currencyMap } = await this.validateAndLoadCurrencies(em, parsed);

      // 5. Persist user.baseCurrencyId immediately inside em so UserCurrencyService resolves it
      user.baseCurrencyId = baseCurrency.id;
      await em.save(UserEntity, user);

      // 6. Provision/sync DEFAULT_STARTER_ACCOUNTS (preserving CAPITAL)
      const capitalAccount = await this.syncStarterAccounts(em, userId, baseCurrency.id);

      // 7. Silently create ONBOARDING_DEFAULT_CATEGORIES
      await this.seedDefaultCategories(em, userId, baseCurrency.id);

      // 8. Idempotently ensure 12 monthly periods + 12 empty 1:1 budgets for today's UTC year
      await seedYearPeriodsAndBudgets(em, userId, currentYear);

      // 9 & 10. Create liquid accounts and post ONE balanced compound opening entry if any balance > 0
      const { accountsCreated, openingTransactionId, totalInitialAssetsBase } =
        await this.createLiquidAccountsAndOpeningEntry(
          em,
          userId,
          today,
          parsed.accounts,
          capitalAccount.id,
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
        const rateToBase = await this.userCurrencyService.getRateToBase(
          userId,
          card.currencyId,
          em,
        );

        await this.createCreditCardUseCase.executeInTransaction(em, userId, {
          name: card.name,
          currencyId: card.currencyId,
          defaultClosingDay: card.defaultClosingDay,
          defaultDueDay: card.defaultDueDay,
          creditLimit: card.creditLimit ?? null,
          openingMode:
            normalizedOpeningBalance > 0
              ? CreditCardOpeningModeSchema.enum.EXISTING
              : CreditCardOpeningModeSchema.enum.NEW,
          openingBalance: normalizedOpeningBalance,
          counterpartType: CreditCardCounterpartTypeSchema.enum.CAPITAL_ADJUSTMENT,
          counterpartAccountId: null,
          preexistingInstallments: [],
        });

        initialLiabilitiesBase += roundCreditCardMoney(
          normalizedOpeningBalance * rateToBase,
          BASE_CURRENCY_DECIMALS,
        );
      }

      // 12. Mark user as onboarded
      user.isOnboarded = true;
      await em.save(UserEntity, user);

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
        user: mapUserEntityToProfile(user, baseCurrency),
      };
    });
  }

  private async validateAndLoadCurrencies(
    em: EntityManager,
    dto: CompleteOnboardingRequest,
  ): Promise<{ baseCurrency: CurrencyEntity; currencyMap: Map<string, CurrencyEntity> }> {
    const baseCurrency = await em.findOne(CurrencyEntity, {
      where: { id: dto.baseCurrencyId },
    });
    if (!baseCurrency) {
      throw new BadRequestException('Moneda principal inválida.');
    }

    assertNoDuplicateNames(dto.accounts, 'cuentas');
    assertNoDuplicateNames(dto.creditCards || [], 'tarjetas');

    const currencyMap = new Map<string, CurrencyEntity>([[baseCurrency.id, baseCurrency]]);

    const extraCurrencyIds = Array.from(
      new Set([
        ...dto.accounts.map((a) => a.currencyId),
        ...(dto.creditCards || []).map((c) => c.currencyId),
      ]),
    ).filter((id) => id !== baseCurrency.id);

    if (extraCurrencyIds.length > 0) {
      const foundCurrencies =
        (await em.find(CurrencyEntity, {
          where: { id: In(extraCurrencyIds) },
        })) || [];
      for (const curr of foundCurrencies) {
        currencyMap.set(curr.id, curr);
      }
      for (const requestedId of extraCurrencyIds) {
        if (!currencyMap.has(requestedId)) {
          throw new BadRequestException('Moneda de cuenta o tarjeta inválida.');
        }
      }
    }

    return { baseCurrency, currencyMap };
  }

  private async syncStarterAccounts(
    em: EntityManager,
    userId: string,
    baseCurrencyId: string,
  ): Promise<AccountEntity> {
    const existingAccounts = (await em.find(AccountEntity, { where: { userId } })) || [];
    let capitalAccount: AccountEntity | null = null;

    for (const def of DEFAULT_STARTER_ACCOUNTS) {
      const normalizedDefName = def.name.trim().toLowerCase();
      const existing = existingAccounts.find(
        (acc) =>
          (def.systemRole && acc.systemRole === def.systemRole) ||
          acc.name.trim().toLowerCase() === normalizedDefName,
      );

      if (existing) {
        const hasEntries =
          typeof em.count === 'function'
            ? (await em.count(JournalEntryEntity, { where: { accountId: existing.id } })) > 0
            : false;

        existing.status = AccountStatus.ACTIVE;
        if (!hasEntries) {
          existing.currencyId = baseCurrencyId;
        }
        if (def.systemRole && !existing.systemRole) {
          existing.systemRole = def.systemRole;
        }
        if (def.isControlAccount) {
          existing.isControlAccount = true;
          existing.controlType = def.controlType || null;
        }

        const saved = await em.save(AccountEntity, existing);
        if (def.systemRole === SystemRoleSchema.enum.CAPITAL) {
          capitalAccount = saved;
        }
      } else {
        const created = em.create(AccountEntity, {
          userId,
          name: def.name,
          type: def.type,
          currencyId: baseCurrencyId,
          status: AccountStatus.ACTIVE,
          isCashOrBank: !!def.isCashOrBank,
          systemRole: def.systemRole || null,
          isControlAccount: !!def.isControlAccount,
          controlType: def.controlType || null,
          metadata: null,
          parentId: null,
        });
        const saved = await em.save(AccountEntity, created);
        if (def.systemRole === SystemRoleSchema.enum.CAPITAL) {
          capitalAccount = saved;
        }
      }
    }

    if (!capitalAccount) {
      throw new InternalServerErrorException('No se pudo provisionar la cuenta Capital');
    }

    return capitalAccount;
  }

  private async seedDefaultCategories(
    em: EntityManager,
    userId: string,
    baseCurrencyId: string,
  ): Promise<void> {
    const existingAccounts = (await em.find(AccountEntity, { where: { userId } })) || [];
    const existingByNameType = new Set(
      existingAccounts.map((a) => `${a.name.trim().toLowerCase()}::${a.type}`),
    );
    const existingByName = new Set(existingAccounts.map((a) => a.name.trim().toLowerCase()));

    const categoriesToCreate: AccountEntity[] = [];
    for (const cat of ONBOARDING_DEFAULT_CATEGORIES) {
      const normalizedName = cat.name.trim().toLowerCase();
      const key = `${normalizedName}::${cat.type}`;
      if (!existingByNameType.has(key) && !existingByName.has(normalizedName)) {
        categoriesToCreate.push(
          em.create(AccountEntity, {
            userId,
            name: cat.name,
            type: cat.type,
            currencyId: baseCurrencyId,
            status: AccountStatus.ACTIVE,
            isCashOrBank: false,
            systemRole: null,
            isControlAccount: false,
            controlType: null,
            metadata: null,
            parentId: null,
          }),
        );
        existingByNameType.add(key);
        existingByName.add(normalizedName);
      }
    }

    if (categoriesToCreate.length > 0) {
      await em.save(AccountEntity, categoriesToCreate);
    }
  }

  private async createLiquidAccountsAndOpeningEntry(
    em: EntityManager,
    userId: string,
    today: string,
    accountsInput: CompleteOnboardingRequest['accounts'],
    capitalAccountId: string,
    currencyMap: Map<string, CurrencyEntity>,
  ): Promise<{
    accountsCreated: number;
    openingTransactionId: string | null;
    totalInitialAssetsBase: number;
  }> {
    const existingAccounts = (await em.find(AccountEntity, { where: { userId } })) || [];
    const existingNames = new Set(existingAccounts.map((a) => a.name.trim().toLowerCase()));

    const debitLines: OpeningDebitLine[] = [];
    let accountsCreated = 0;

    for (const acc of accountsInput) {
      const trimmedName = acc.name.trim();
      if (existingNames.has(trimmedName.toLowerCase())) {
        throw new BadRequestException(
          `El nombre de cuenta "${trimmedName}" ya existe o está reservado.`,
        );
      }
      existingNames.add(trimmedName.toLowerCase());

      const createdAccount = em.create(AccountEntity, {
        userId,
        name: trimmedName,
        type: AccountType.ASSET,
        currencyId: acc.currencyId,
        status: AccountStatus.ACTIVE,
        isCashOrBank: true,
        systemRole: null,
        isControlAccount: false,
        controlType: null,
        metadata: null,
        parentId: null,
      });
      const savedAccount = await em.save(AccountEntity, createdAccount);
      accountsCreated += 1;

      const accCurrency = currencyMap.get(acc.currencyId);
      const nativeDecimals = accCurrency?.decimalPlaces ?? 2;
      const normalizedBalance = roundCreditCardMoney(acc.initialBalance, nativeDecimals);

      if (normalizedBalance > 0) {
        const rateAtDate = await this.userCurrencyService.getRateToBase(userId, acc.currencyId, em);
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

    await this.ensurePeriodService.ensurePeriod(em, userId, today.substring(0, 7));

    const openingTx = await em.save(
      TransactionEntity,
      em.create(TransactionEntity, {
        userId,
        accountingDate: today,
        description: 'Saldos iniciales de onboarding',
        originModule: TransactionOriginModuleSchema.enum.MANUAL,
        originEntityId: null,
      }),
    );

    const debitEntryType = JournalEntryRequestSchema.shape.entryType.enum.DEBIT;
    const creditEntryType = JournalEntryRequestSchema.shape.entryType.enum.CREDIT;

    const journalEntries: JournalEntryEntity[] = [
      ...debitLines.map((line) =>
        em.create(JournalEntryEntity, {
          transactionId: openingTx.id,
          accountId: line.account.id,
          entryType: debitEntryType,
          amount: line.amount,
          amountBase: line.amountBase,
          rateAtDate: line.rateAtDate,
        }),
      ),
      em.create(JournalEntryEntity, {
        transactionId: openingTx.id,
        accountId: capitalAccountId,
        entryType: creditEntryType,
        amount: totalInitialAssetsBase,
        amountBase: totalInitialAssetsBase,
        rateAtDate: 1,
      }),
    ];

    const debitsBase = journalEntries
      .filter((entry) => entry.entryType === debitEntryType)
      .reduce((sum, entry) => sum + Number(entry.amountBase), 0);
    const creditsBase = journalEntries
      .filter((entry) => entry.entryType === creditEntryType)
      .reduce((sum, entry) => sum + Number(entry.amountBase), 0);

    if (Math.abs(debitsBase - creditsBase) >= CREDIT_CARD_BALANCE_TOLERANCE) {
      throw new BadRequestException('El asiento de apertura no balancea entre Debe y Haber.');
    }

    await em.save(JournalEntryEntity, journalEntries);

    const balanceDeltas = [
      ...debitLines.map((line) => ({
        accountId: line.account.id,
        debitDiff: line.amountBase,
        creditDiff: 0,
      })),
      {
        accountId: capitalAccountId,
        debitDiff: 0,
        creditDiff: totalInitialAssetsBase,
      },
    ];

    await this.balanceUpdateService.updateBalances(em, userId, today, balanceDeltas);

    return {
      accountsCreated,
      openingTransactionId: openingTx.id,
      totalInitialAssetsBase,
    };
  }
}
