import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import {
  addMonthsToPeriod,
  CreateCreditCardInstallmentPlanRequest,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreditCardDetailResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { AccountEntity } from '../../infrastructure/database/entities/account.entity';
import { CreditCardEntity } from '../../infrastructure/database/entities/credit-card.entity';
import { CreditCardInstallmentEntity } from '../../infrastructure/database/entities/credit-card-installment.entity';
import { CreditCardInstallmentPlanEntity } from '../../infrastructure/database/entities/credit-card-installment-plan.entity';
import { CreditCardStatementEntity } from '../../infrastructure/database/entities/credit-card-statement.entity';
import { SystemAccountService } from '../commitments/system-account.service';
import { UserCurrencyService } from '../currencies/user-currency.service';
import { isControlAccount } from '../ledger/transaction-guards';
import {
  distributeInstallmentPrincipals,
  getOrCreateDefaultInterestExpenseAccount,
} from '../../domain/credit-cards/credit-card-calculator';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class CreateInstallmentPlanUseCase {
  constructor(
    private readonly dataSource: DataSource,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    dto: CreateCreditCardInstallmentPlanRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = CreateCreditCardInstallmentPlanRequestSchema.parse(dto);
    let resolvedRateToBase = 1;

    await this.dataSource.transaction('SERIALIZABLE', async (em) => {
      const card = await em.findOne(CreditCardEntity, {
        where: { id: cardId, userId },
        relations: ['currency'],
      });
      if (!card) {
        throw new NotFoundException('Tarjeta de crédito no encontrada');
      }
      if (card.status !== 'ACTIVE') {
        throw new BadRequestException('No se pueden registrar cuotas en una tarjeta archivada.');
      }

      const decimals = card.currency?.decimalPlaces ?? 0;
      const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId, em);
      resolvedRateToBase = rateToBase;

      const totalCapital = roundCreditCardMoney(parsed.totalCapital, decimals);
      const remainingCount = parsed.installmentsCount - parsed.startInstallmentNumber + 1;
      if (remainingCount < 1) {
        throw new BadRequestException('La cantidad de cuotas restantes debe ser al menos 1.');
      }

      let categoryAccount: AccountEntity;
      if (parsed.isPreexisting && !parsed.categoryAccountId) {
        categoryAccount = await this.systemAccountService.getOrCreateSystemAccount(
          em,
          userId,
          'CAPITAL',
        );
      } else {
        const found = await em.findOne(AccountEntity, {
          where: { id: parsed.categoryAccountId!, userId },
        });
        if (!found) {
          throw new NotFoundException('Categoría contable no encontrada');
        }
        if (found.status === 'INACTIVE') {
          throw new BadRequestException(`La cuenta "${found.name}" está inactiva`);
        }
        if (found.isCashOrBank || isControlAccount(found)) {
          throw new BadRequestException(
            `La cuenta "${found.name}" debe ser una categoría o cuenta no líquida.`,
          );
        }
        if (!parsed.isPreexisting && found.type !== 'EXPENSE' && found.type !== 'ASSET') {
          throw new BadRequestException(
            `La cuenta "${found.name}" debe ser una categoría de Gasto o Activo.`,
          );
        }
        categoryAccount = found;
      }

      let interestExpenseAccountId: string | null = null;
      if (parsed.withInterest) {
        if (parsed.interestExpenseAccountId) {
          const intAcc = await em.findOne(AccountEntity, {
            where: { id: parsed.interestExpenseAccountId, userId },
          });
          if (
            !intAcc ||
            intAcc.status === 'INACTIVE' ||
            intAcc.type !== 'EXPENSE' ||
            intAcc.isCashOrBank ||
            isControlAccount(intAcc)
          ) {
            throw new BadRequestException(
              'La cuenta de gasto de interés debe ser un gasto operable.',
            );
          }
          interestExpenseAccountId = intAcc.id;
        } else {
          const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId, em);
          const defaultInt = await getOrCreateDefaultInterestExpenseAccount(
            em,
            userId,
            userBaseCurrency.id,
          );
          interestExpenseAccountId = defaultInt.id;
        }
      }

      const principals = distributeInstallmentPrincipals(totalCapital, remainingCount, decimals);

      if (parsed.withInterest && parsed.interestInputMode === 'TOTAL_INSTALLMENT_AMOUNT') {
        if (parsed.totalInstallmentAmount === undefined) {
          throw new BadRequestException('Debe indicar el monto de cada cuota.');
        }
        const avgPrincipal = totalCapital / remainingCount;
        if (parsed.totalInstallmentAmount + 0.0001 < avgPrincipal) {
          throw new BadRequestException(
            'El monto de cuota con interés no puede ser menor al capital por cuota.',
          );
        }
      }

      const amountBase = roundCreditCardMoney(totalCapital * rateToBase, 4);
      const { transaction: purchaseTx } = await this.systemAccountService.postDoubleEntry(
        em,
        userId,
        {
          accountingDate: parsed.purchaseDate,
          description: parsed.isPreexisting
            ? `[Tarjeta] Cuotas vigentes · ${parsed.description.trim()}`
            : `[Tarjeta] Compra en ${parsed.installmentsCount} cuotas · ${parsed.description.trim()}`,
          debitAccountId: categoryAccount.id,
          creditAccountId: card.liabilityAccountId,
          amountBase,
          originModule: 'CREDIT_CARD',
          originEntityId: card.id,
        },
      );

      const savedPlan = await em.save(
        CreditCardInstallmentPlanEntity,
        em.create(CreditCardInstallmentPlanEntity, {
          creditCardId: card.id,
          purchaseTransactionId: purchaseTx.id,
          description: parsed.description.trim(),
          categoryAccountId: categoryAccount.id,
          interestExpenseAccountId,
          purchaseDate: parsed.purchaseDate,
          totalCapital,
          startInstallmentNumber: parsed.startInstallmentNumber,
          installmentsCount: parsed.installmentsCount,
          withInterest: Boolean(parsed.withInterest),
          isPreexisting: Boolean(parsed.isPreexisting),
          status: 'ACTIVE',
        }),
      );

      const targetPeriods: string[] = [];
      const instRows: CreditCardInstallmentEntity[] = [];

      for (let idx = 0; idx < remainingCount; idx++) {
        const principalAmount = principals[idx];
        let interestAmount = 0;
        if (parsed.withInterest) {
          if (
            parsed.interestInputMode === 'TOTAL_INSTALLMENT_AMOUNT' &&
            parsed.totalInstallmentAmount !== undefined
          ) {
            interestAmount = Math.max(
              0,
              roundCreditCardMoney(parsed.totalInstallmentAmount - principalAmount, decimals),
            );
          } else {
            interestAmount = roundCreditCardMoney(
              parsed.interestAmountPerInstallment ?? 0,
              decimals,
            );
          }
        }

        const targetPeriod = addMonthsToPeriod(parsed.firstStatementPeriod, idx);
        targetPeriods.push(targetPeriod);

        instRows.push(
          em.create(CreditCardInstallmentEntity, {
            planId: savedPlan.id,
            installmentNumber: parsed.startInstallmentNumber + idx,
            targetStatementPeriod: targetPeriod,
            principalAmount,
            interestAmount,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'SCHEDULED',
          }),
        );
      }

      await em.save(CreditCardInstallmentEntity, instRows);

      // If any scheduled installment lands in an already-closed statement, mark needsReview = true
      if (targetPeriods.length > 0) {
        const affectedClosed = await em.find(CreditCardStatementEntity, {
          where: {
            creditCardId: card.id,
            statementPeriod: In(Array.from(new Set(targetPeriods))),
          },
        });
        for (const st of affectedClosed || []) {
          if (st.closedAt !== null && !st.needsReview) {
            st.needsReview = true;
            await em.save(CreditCardStatementEntity, st);
          }
        }
      }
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
