import { Injectable } from '@nestjs/common';
import {
  addMonthsToPeriod,
  computeCycleDatesForPeriod,
  CreateCreditCardRequest,
  CreateCreditCardRequestSchema,
  CreditCardDetailResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { Account } from '../../accounts/domain/account.model';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { CurrencyRepository } from '../../currencies/domain/repositories/currency.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { isControlAccount } from '../../ledger/application/transaction-guards';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../domain/credit-card-calculator';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { getOrCreateDefaultInterestExpenseAccount } from './credit-card-interest-account.helper';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class CreateCreditCardUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly currencyRepository: CurrencyRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  private async resolveCounterpartAccount(
    userId: string,
    counterpartType: 'CASH_TRANSFER' | 'CATEGORY' | 'CAPITAL_ADJUSTMENT',
    counterpartAccountId?: string | null,
  ): Promise<{ id: string; name: string }> {
    if (counterpartType === 'CAPITAL_ADJUSTMENT') {
      return this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL');
    }

    if (!counterpartAccountId) {
      throw new DomainValidationException('Debe seleccionar una cuenta contrapartida.');
    }

    const account = await this.accountRepository.findById(counterpartAccountId, userId);
    if (!account || !account.id) {
      throw new EntityNotFoundException('Cuenta contrapartida no encontrada');
    }
    if (account.status === 'INACTIVE') {
      throw new DomainValidationException(`La cuenta "${account.name}" está inactiva`);
    }
    if (isControlAccount(account)) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" es una cuenta de control y no puede usarse como contrapartida.`,
      );
    }

    if (counterpartType === 'CASH_TRANSFER') {
      if (!account.isCashOrBank) {
        throw new DomainValidationException(
          `La cuenta "${account.name}" debe ser líquida (Caja o Banco).`,
        );
      }
      return { id: account.id, name: account.name };
    }

    // CATEGORY
    if (account.isCashOrBank || (account.type !== 'EXPENSE' && account.type !== 'INCOME')) {
      throw new DomainValidationException(
        `La cuenta "${account.name}" debe ser una categoría de Gasto o Ingreso.`,
      );
    }
    return { id: account.id, name: account.name };
  }

  async createCard(
    userId: string,
    dto: CreateCreditCardRequest,
    timezoneOffset?: number,
  ): Promise<string> {
    const parsed = CreateCreditCardRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    return this.txManager.runInTransaction(
      async () => {
        const currency = parsed.currencyId
          ? await this.currencyRepository.findById(parsed.currencyId)
          : await this.userCurrencyService.getUserBaseCurrency(userId);

        if (!currency) {
          throw new EntityNotFoundException('Moneda de la tarjeta no encontrada');
        }

        const decimals = currency.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, currency.id);

        const uniqueAccountName = await this.systemAccountService.resolveUniqueAccountName(
          userId,
          parsed.name,
        );

        const liabilityAccount = await this.accountRepository.save(
          new Account(
            undefined,
            userId,
            uniqueAccountName,
            'LIABILITY',
            currency.id,
            null,
            'ACTIVE',
            false,
            null,
            null,
            true,
            'CREDIT_CARD',
          ),
        );

        const openingDate = parsed.openingDate || todayIso;

        let card = await this.creditCardRepository.saveCard({
          userId,
          name: parsed.name.trim(),
          currencyId: currency.id,
          liabilityAccountId: liabilityAccount.id!,
          defaultClosingDay: parsed.defaultClosingDay,
          defaultDueDay: parsed.defaultDueDay,
          creditLimit:
            parsed.creditLimit !== undefined && parsed.creditLimit !== null
              ? roundCreditCardMoney(parsed.creditLimit, decimals)
              : null,
          openingDate,
          openingTransactionId: null,
          status: 'ACTIVE',
        });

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

          let counterpartAccount: { id: string; name: string } | null = null;
          if (openingBalance > 0 || preexisting.length > 0) {
            counterpartAccount = await this.resolveCounterpartAccount(
              userId,
              parsed.counterpartType || 'CAPITAL_ADJUSTMENT',
              parsed.counterpartAccountId,
            );
          }

          if (openingBalance > 0 && counterpartAccount) {
            const amountBase = roundCreditCardMoney(openingBalance * rateToBase, 4);
            const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
              accountingDate: openingDate,
              description: `[Tarjeta] Saldo inicial · ${card.name}`,
              debitAccountId: counterpartAccount.id,
              creditAccountId: liabilityAccount.id!,
              amountBase,
              originModule: 'CREDIT_CARD',
              originEntityId: card.id,
            });
            card = await this.creditCardRepository.saveCard({
              ...card,
              openingTransactionId: transaction.id!,
            });
          }

          for (const item of preexisting) {
            const remainingCount = item.installmentsCount - item.startInstallmentNumber + 1;
            const principalPerInst = roundCreditCardMoney(item.principalPerInstallment, decimals);
            const totalPlanCapital = roundCreditCardMoney(
              principalPerInst * remainingCount,
              decimals,
            );

            const planCounterpart = item.categoryAccountId
              ? await this.resolveCounterpartAccount(userId, 'CATEGORY', item.categoryAccountId)
              : counterpartAccount ||
                (await this.systemAccountService.getOrCreateSystemAccount(userId, 'CAPITAL'));

            const planAmountBase = roundCreditCardMoney(totalPlanCapital * rateToBase, 4);
            const { transaction: purchaseTx } = await this.systemAccountService.postDoubleEntry(
              userId,
              {
                accountingDate: openingDate,
                description: `[Tarjeta] Cuotas vigentes · ${item.description}`,
                debitAccountId: planCounterpart.id,
                creditAccountId: liabilityAccount.id!,
                amountBase: planAmountBase,
                originModule: 'CREDIT_CARD',
                originEntityId: card.id,
              },
            );

            let interestExpenseAccountId: string | null = null;
            if (item.withInterest) {
              if (item.interestExpenseAccountId) {
                const expAcc = await this.resolveCounterpartAccount(
                  userId,
                  'CATEGORY',
                  item.interestExpenseAccountId,
                );
                interestExpenseAccountId = expAcc.id;
              } else {
                const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
                const defExp = await getOrCreateDefaultInterestExpenseAccount(
                  this.accountRepository,
                  userId,
                  userBaseCurrency.id,
                );
                interestExpenseAccountId = defExp.id!;
              }
            }

            const savedPlan = await this.creditCardRepository.saveInstallmentPlan({
              creditCardId: card.id,
              purchaseTransactionId: purchaseTx.id!,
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
              terminatedAtDate: null,
              terminatedStatementPeriod: null,
              acceleratedCapitalAmount: null,
              refundedBilledCapital: null,
              decayFeeTransactionId: null,
              refundTransactionId: null,
              terminationSnapshotJson: null,
            });

            const firstPeriod =
              item.firstStatementPeriod || addMonthsToPeriod(openingCyclePeriod, 1);
            const interestPerInst = item.withInterest
              ? roundCreditCardMoney(item.interestPerInstallment ?? 0, decimals)
              : 0;

            const instRows = [];
            for (let offset = 0; offset < remainingCount; offset++) {
              instRows.push({
                planId: savedPlan.id,
                installmentNumber: item.startInstallmentNumber + offset,
                targetStatementPeriod: addMonthsToPeriod(firstPeriod, offset),
                principalAmount: principalPerInst,
                interestAmount: interestPerInst,
                interestTransactionId: null,
                absorbedByCatchup: false,
                status: 'SCHEDULED' as const,
              });
            }
            await this.creditCardRepository.saveInstallments(instRows);
          }

          // Auto-close the opening period if its closing date already passed vs today
          if (todayIso > openingCycleDates.closingDate) {
            await this.creditCardRepository.saveStatement({
              creditCardId: card.id,
              statementPeriod: openingCyclePeriod,
              closingDate: openingCycleDates.closingDate,
              dueDate: openingCycleDates.dueDate,
              nextClosingDate: null,
              nextDueDate: null,
              minimumPayment: null,
              closingChargesJson: [],
              closingChargesTransactionId: null,
              balanceAdjustmentMetaJson: null,
              balanceAdjustmentTransactionId: null,
              closedAt: new Date(),
              closedByCatchup: false,
              needsReview: false,
              lastClosedTotal: openingBalance,
            });
          }
        }

        if (card.openingTransactionId) {
          await this.creditCardRepository.updateTransactionOrigin(
            card.openingTransactionId,
            card.id,
          );
        }

        return card.id;
      },
      { isolation: 'SERIALIZABLE' },
    );
  }

  async execute(
    userId: string,
    dto: CreateCreditCardRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const cardId = await this.createCard(userId, dto, timezoneOffset);

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          timezoneOffset,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
