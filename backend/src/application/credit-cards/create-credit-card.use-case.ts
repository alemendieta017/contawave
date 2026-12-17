import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  addMonthsToPeriod,
  computeCycleDatesForPeriod,
  CreateCreditCardRequest,
  CreateCreditCardRequestSchema,
  CreditCardDetailResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CurrencyEntity } from '../../infrastructure/database/entities/currency.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { TransactionEntity } from '../../infrastructure/database/entities/transaction.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { isControlAccount } from '../ledger/transaction-guards';
import {
  getOrCreateDefaultInterestExpenseAccount,
  resolveTodayIso,
} from '../../domain/credit-cards/credit-card-calculator';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class CreateCreditCardUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private async resolveCounterpartAccount(
    em: EntityManager,
    userId: string,
    counterpartType: 'CASH_TRANSFER' | 'CATEGORY' | 'CAPITAL_ADJUSTMENT',
    counterpartAccountId?: string | null,
  ): Promise<AccountEntity> {
    if (counterpartType === 'CAPITAL_ADJUSTMENT') {
      return this.systemAccountService.getOrCreateSystemAccount(em, userId, 'CAPITAL');
    }

    if (!counterpartAccountId) {
      throw new BadRequestException('Debe seleccionar una cuenta contrapartida.');
    }

    const account = await em.findOne(AccountEntity, {
      where: { id: counterpartAccountId, userId },
    });
    if (!account) {
      throw new NotFoundException('Cuenta contrapartida no encontrada');
    }
    if (account.status === 'INACTIVE') {
      throw new BadRequestException(`La cuenta "${account.name}" está inactiva`);
    }
    if (isControlAccount(account)) {
      throw new BadRequestException(
        `La cuenta "${account.name}" es una cuenta de control y no puede usarse como contrapartida.`,
      );
    }

    if (counterpartType === 'CASH_TRANSFER') {
      if (!account.isCashOrBank) {
        throw new BadRequestException(
          `La cuenta "${account.name}" debe ser líquida (Caja o Banco).`,
        );
      }
      return account;
    }

    // CATEGORY
    if (account.isCashOrBank || (account.type !== 'EXPENSE' && account.type !== 'INCOME')) {
      throw new BadRequestException(
        `La cuenta "${account.name}" debe ser una categoría de Gasto o Ingreso.`,
      );
    }
    return account;
  }

  async execute(
    userId: string,
    dto: CreateCreditCardRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = CreateCreditCardRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    let resolvedRateToBase = 1;
    const cardId = await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const currency = parsed.currencyId
        ? await em.findOne(CurrencyEntity, { where: { id: parsed.currencyId } })
        : await this.userCurrencyService.getUserBaseCurrency(userId, em);

      if (!currency) {
        throw new NotFoundException('Moneda de la tarjeta no encontrada');
      }

      const decimals = currency.decimalPlaces ?? 0;
      const rateToBase = await this.userCurrencyService.getRateToBase(userId, currency.id, em);
      resolvedRateToBase = rateToBase;

      const uniqueAccountName = await this.systemAccountService.resolveUniqueAccountName(
        em,
        userId,
        parsed.name,
      );

      const liabilityAccount = await em.save(
        AccountEntity,
        em.create(AccountEntity, {
          userId,
          name: uniqueAccountName,
          type: 'LIABILITY',
          currencyId: currency.id,
          status: 'ACTIVE',
          isCashOrBank: false,
          systemRole: null,
          isControlAccount: true,
          controlType: 'CREDIT_CARD',
          metadata: null,
          parentId: null,
        }),
      );

      const openingDate = parsed.openingDate || todayIso;

      const card = await em.save(
        CreditCardEntity,
        em.create(CreditCardEntity, {
          userId,
          name: parsed.name.trim(),
          currencyId: currency.id,
          liabilityAccountId: liabilityAccount.id,
          defaultClosingDay: parsed.defaultClosingDay,
          defaultDueDay: parsed.defaultDueDay,
          creditLimit:
            parsed.creditLimit !== undefined && parsed.creditLimit !== null
              ? roundCreditCardMoney(parsed.creditLimit, decimals)
              : null,
          openingDate,
          openingTransactionId: null,
          status: 'ACTIVE',
        }),
      );

      if (parsed.openingMode === 'EXISTING') {
        const openingBalance = roundCreditCardMoney(parsed.openingBalance ?? 0, decimals);
        const preexisting = parsed.preexistingInstallments || [];

        const rawMonth = openingDate.substring(0, 7);
        const baseOpeningDates = computeCycleDatesForPeriod(
          rawMonth,
          parsed.defaultClosingDay,
          parsed.defaultDueDay,
        );
        const openingCyclePeriod =
          openingDate <= baseOpeningDates.closingDate ? rawMonth : addMonthsToPeriod(rawMonth, 1);
        const openingCycleDates = computeCycleDatesForPeriod(
          openingCyclePeriod,
          parsed.defaultClosingDay,
          parsed.defaultDueDay,
        );

        let counterpartAccount: AccountEntity | null = null;
        if (openingBalance > 0 || preexisting.length > 0) {
          counterpartAccount = await this.resolveCounterpartAccount(
            em,
            userId,
            parsed.counterpartType || 'CAPITAL_ADJUSTMENT',
            parsed.counterpartAccountId,
          );
        }

        if (openingBalance > 0 && counterpartAccount) {
          const amountBase = roundCreditCardMoney(openingBalance * rateToBase, 4);
          const { transaction } = await this.systemAccountService.postDoubleEntry(em, userId, {
            accountingDate: openingDate,
            description: `[Tarjeta] Saldo inicial · ${card.name}`,
            debitAccountId: counterpartAccount.id,
            creditAccountId: liabilityAccount.id,
            amountBase,
            originModule: 'CREDIT_CARD',
            originEntityId: card.id,
          });
          card.openingTransactionId = transaction.id;
          await em.save(CreditCardEntity, card);
        }

        for (const item of preexisting) {
          const remainingCount = item.installmentsCount - item.startInstallmentNumber + 1;
          const principalPerInst = roundCreditCardMoney(item.principalPerInstallment, decimals);
          const totalPlanCapital = roundCreditCardMoney(
            principalPerInst * remainingCount,
            decimals,
          );

          const planCounterpart = item.categoryAccountId
            ? await this.resolveCounterpartAccount(em, userId, 'CATEGORY', item.categoryAccountId)
            : counterpartAccount ||
              (await this.systemAccountService.getOrCreateSystemAccount(em, userId, 'CAPITAL'));

          const planAmountBase = roundCreditCardMoney(totalPlanCapital * rateToBase, 4);
          const { transaction: purchaseTx } = await this.systemAccountService.postDoubleEntry(
            em,
            userId,
            {
              accountingDate: openingDate,
              description: `[Tarjeta] Cuotas vigentes · ${item.description}`,
              debitAccountId: planCounterpart.id,
              creditAccountId: liabilityAccount.id,
              amountBase: planAmountBase,
              originModule: 'CREDIT_CARD',
              originEntityId: card.id,
            },
          );

          let interestExpenseAccountId: string | null = null;
          if (item.withInterest) {
            if (item.interestExpenseAccountId) {
              const expAcc = await this.resolveCounterpartAccount(
                em,
                userId,
                'CATEGORY',
                item.interestExpenseAccountId,
              );
              interestExpenseAccountId = expAcc.id;
            } else {
              const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(
                userId,
                em,
              );
              const defExp = await getOrCreateDefaultInterestExpenseAccount(
                em,
                userId,
                userBaseCurrency.id,
              );
              interestExpenseAccountId = defExp.id;
            }
          }

          const savedPlan = await em.save(
            CreditCardInstallmentPlanEntity,
            em.create(CreditCardInstallmentPlanEntity, {
              creditCardId: card.id,
              purchaseTransactionId: purchaseTx.id,
              description: item.description.trim(),
              categoryAccountId: planCounterpart.id,
              interestExpenseAccountId,
              purchaseDate: openingDate,
              totalCapital: totalPlanCapital,
              startInstallmentNumber: item.startInstallmentNumber,
              installmentsCount: item.installmentsCount,
              withInterest: Boolean(item.withInterest),
              isPreexisting: true,
              status: 'ACTIVE',
            }),
          );

          const firstPeriod = item.firstStatementPeriod || addMonthsToPeriod(openingCyclePeriod, 1);
          const interestPerInst = item.withInterest
            ? roundCreditCardMoney(item.interestPerInstallment ?? 0, decimals)
            : 0;

          const instRows: CreditCardInstallmentEntity[] = [];
          for (let offset = 0; offset < remainingCount; offset++) {
            instRows.push(
              em.create(CreditCardInstallmentEntity, {
                planId: savedPlan.id,
                installmentNumber: item.startInstallmentNumber + offset,
                targetStatementPeriod: addMonthsToPeriod(firstPeriod, offset),
                principalAmount: principalPerInst,
                interestAmount: interestPerInst,
                interestTransactionId: null,
                absorbedByCatchup: false,
                status: 'SCHEDULED',
              }),
            );
          }
          await em.save(CreditCardInstallmentEntity, instRows);
        }

        // Auto-close the opening period if its closing date already passed vs today
        if (todayIso > openingCycleDates.closingDate) {
          await em.save(
            CreditCardStatementEntity,
            em.create(CreditCardStatementEntity, {
              creditCardId: card.id,
              statementPeriod: openingCyclePeriod,
              closingDate: openingCycleDates.closingDate,
              dueDate: openingCycleDates.dueDate,
              closedAt: new Date(),
              closedByCatchup: false,
              needsReview: false,
              lastClosedTotal: openingBalance,
              closingChargesJson: [],
            }),
          );
        }
      }

      if (card.openingTransactionId && typeof em.update === 'function') {
        await em.update(
          TransactionEntity,
          { id: card.openingTransactionId },
          { originEntityId: card.id },
        );
      }

      return card.id;
    });

    return this.dataSource.transaction('READ COMMITTED', async (em) =>
      buildCreditCardDetail(em, userId, cardId, {
        timezoneOffset,
        rateToBase: resolvedRateToBase,
        userCurrencyService: this.userCurrencyService,
      }),
    );
  }
}
