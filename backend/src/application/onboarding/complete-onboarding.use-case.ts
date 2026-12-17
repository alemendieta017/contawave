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
  DEFAULT_STARTER_ACCOUNTS,
  ONBOARDING_DEFAULT_CATEGORIES,
  roundCreditCardMoney,
  SupportedCurrencyCode,
  UserProfile,
} from '@sistema-contable/shared';
import { UserEntity } from '../../infrastructure/database/entities/user.entity';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { JournalEntryEntity } from '../../infrastructure/database/entities/journal-entry.entity';
import { PeriodEntity } from '../../infrastructure/database/entities/period.entity';
import { BudgetEntity } from '../../infrastructure/database/entities/budget.entity';
import { FRIENDLY_MONTH_NAMES } from '../../domain/common/date.utils';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { EnsurePeriodService } from '../periods/ensure-period.service';
import { BalanceUpdateService } from '../periods/balance-update.service';
import { CreateCreditCardUseCase } from '../credit-cards/create-credit-card.use-case';

interface OpeningDebitLine {
  account: AccountEntity;
  amount: number;
  amountBase: number;
  rateAtDate: number;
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

      // 3 & 4. Validate currencies and unique liquid account names
      const { baseCurrency, currencyMap } = await this.validateAndLoadCurrencies(em, parsed);

      // 5. Persist user.baseCurrencyId immediately inside em so UserCurrencyService resolves it
      user.baseCurrencyId = baseCurrency.id;
      await em.save(UserEntity, user);

      // 6. Provision/sync DEFAULT_STARTER_ACCOUNTS (preserving CAPITAL)
      const capitalAccount = await this.syncStarterAccounts(em, userId, baseCurrency.id);

      // 7. Silently create ONBOARDING_DEFAULT_CATEGORIES
      await this.seedDefaultCategories(em, userId, baseCurrency.id);

      // 8. Idempotently ensure 12 monthly periods + 12 empty 1:1 budgets for the current year
      await this.ensureYearPeriodsAndBudgets(em, userId, new Date().getFullYear());

      // 9 & 10. Create liquid accounts and post ONE balanced compound opening entry if any balance > 0
      const { accountsCreated, openingTransactionId, totalInitialAssetsBase } =
        await this.createLiquidAccountsAndOpeningEntry(
          em,
          userId,
          parsed.accounts,
          capitalAccount.id,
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
          openingMode: normalizedOpeningBalance > 0 ? 'EXISTING' : 'NEW',
          openingBalance: normalizedOpeningBalance,
          counterpartType: 'CAPITAL_ADJUSTMENT',
          counterpartAccountId: null,
          preexistingInstallments: [],
        });

        initialLiabilitiesBase += Number((normalizedOpeningBalance * rateToBase).toFixed(4));
      }

      // 12. Mark user as onboarded
      user.isOnboarded = true;
      await em.save(UserEntity, user);

      // 13 & 14. Compute Net Worth summary and return CompleteOnboardingResponse
      const initialAssets = Number(totalInitialAssetsBase.toFixed(4));
      const initialLiabilities = Number(initialLiabilitiesBase.toFixed(4));
      const initialNetWorth = Number((initialAssets - initialLiabilities).toFixed(4));

      return {
        success: true,
        initialAssets,
        initialLiabilities,
        initialNetWorth,
        openingTransactionId,
        accountsCreated,
        creditCardsCreated: creditCards.length,
        user: this.buildUserProfile(user, baseCurrency),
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

    const currencyMap = new Map<string, CurrencyEntity>([[baseCurrency.id, baseCurrency]]);

    const seenAccountNames = new Set<string>();
    for (const acc of dto.accounts) {
      const normalizedName = acc.name.trim().toLowerCase();
      if (seenAccountNames.has(normalizedName)) {
        throw new BadRequestException('Los nombres de las cuentas no pueden repetirse.');
      }
      seenAccountNames.add(normalizedName);
    }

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
        if (def.systemRole === 'CAPITAL') {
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
        if (def.systemRole === 'CAPITAL') {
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

  private async ensureYearPeriodsAndBudgets(
    em: EntityManager,
    userId: string,
    year: number,
  ): Promise<void> {
    const monthNames = Array.from(
      { length: 12 },
      (_, m) => `${year}-${String(m + 1).padStart(2, '0')}`,
    );

    const existingPeriods = (await em.find(PeriodEntity, { where: { userId } })) || [];
    const periodByName = new Map(existingPeriods.map((p) => [p.name, p]));

    const periodsToCreate: PeriodEntity[] = [];
    for (let m = 0; m < 12; m++) {
      const periodName = monthNames[m];
      if (!periodByName.has(periodName)) {
        const startDate = `${periodName}-01`;
        const endDate = new Date(Date.UTC(year, m + 1, 0)).toISOString().split('T')[0];
        periodsToCreate.push(
          em.create(PeriodEntity, {
            userId,
            name: periodName,
            startDate,
            endDate,
            status: 'OPEN',
          }),
        );
      }
    }

    if (periodsToCreate.length > 0) {
      const savedPeriods = await em.save(PeriodEntity, periodsToCreate);
      const list = Array.isArray(savedPeriods) ? savedPeriods : [savedPeriods];
      for (const savedPeriod of list) {
        periodByName.set(savedPeriod.name, savedPeriod);
      }
    }

    const existingBudgets = (await em.find(BudgetEntity, { where: { userId } })) || [];
    const budgetPeriodIds = new Set(existingBudgets.map((b) => b.periodId));

    const budgetsToCreate: BudgetEntity[] = [];
    for (let m = 0; m < 12; m++) {
      const period = periodByName.get(monthNames[m]);
      if (period && !budgetPeriodIds.has(period.id)) {
        budgetsToCreate.push(
          em.create(BudgetEntity, {
            userId,
            periodId: period.id,
            name: `${FRIENDLY_MONTH_NAMES[m]} ${year}`,
          }),
        );
        budgetPeriodIds.add(period.id);
      }
    }

    if (budgetsToCreate.length > 0) {
      await em.save(BudgetEntity, budgetsToCreate);
    }
  }

  private async createLiquidAccountsAndOpeningEntry(
    em: EntityManager,
    userId: string,
    accountsInput: CompleteOnboardingRequest['accounts'],
    capitalAccountId: string,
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

      if (acc.initialBalance > 0) {
        const rateAtDate = await this.userCurrencyService.getRateToBase(userId, acc.currencyId, em);
        const amountBase = Number((acc.initialBalance * rateAtDate).toFixed(4));
        if (amountBase > 0) {
          debitLines.push({
            account: savedAccount,
            amount: acc.initialBalance,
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

    const totalDebitsBase = debitLines.reduce((sum, item) => sum + item.amountBase, 0);
    const totalInitialAssetsBase = Number(totalDebitsBase.toFixed(4));
    const totalCreditsBase = totalInitialAssetsBase;

    if (Math.abs(totalDebitsBase - totalCreditsBase) >= 0.0001) {
      throw new BadRequestException('El asiento de apertura no balancea entre Debe y Haber.');
    }

    const today = new Date().toISOString().substring(0, 10);
    await this.ensurePeriodService.ensurePeriod(em, userId, today.substring(0, 7));

    const openingTx = await em.save(
      TransactionEntity,
      em.create(TransactionEntity, {
        userId,
        accountingDate: today,
        description: 'Saldos iniciales de onboarding',
        originModule: 'MANUAL',
        originEntityId: null,
      }),
    );

    const journalEntries: JournalEntryEntity[] = [
      ...debitLines.map((line) =>
        em.create(JournalEntryEntity, {
          transactionId: openingTx.id,
          accountId: line.account.id,
          entryType: 'DEBIT' as const,
          amount: line.amount,
          amountBase: line.amountBase,
          rateAtDate: line.rateAtDate,
        }),
      ),
      em.create(JournalEntryEntity, {
        transactionId: openingTx.id,
        accountId: capitalAccountId,
        entryType: 'CREDIT' as const,
        amount: totalInitialAssetsBase,
        amountBase: totalInitialAssetsBase,
        rateAtDate: 1,
      }),
    ];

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

  private buildUserProfile(user: UserEntity, baseCurrency: CurrencyEntity): UserProfile {
    return {
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      avatarUrl: user.avatarUrl ?? null,
      isOnboarded: true,
      hasPassword: Boolean(user.passwordHash),
      baseCurrencyId: baseCurrency.id,
      baseCurrency: {
        id: baseCurrency.id,
        code: baseCurrency.code as SupportedCurrencyCode,
        name: baseCurrency.name,
        symbol: baseCurrency.symbol,
        decimalPlaces: baseCurrency.decimalPlaces,
        isBase: true,
        rateToBase: 1,
      },
      createdAt:
        user.createdAt instanceof Date
          ? user.createdAt.toISOString()
          : (user.createdAt as string | undefined),
    };
  }
}
