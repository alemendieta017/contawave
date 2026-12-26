import { Injectable } from '@nestjs/common';
import {
  addMonthsToPeriod,
  CreateCreditCardInstallmentPlanRequest,
  CreateCreditCardInstallmentPlanRequestSchema,
  CreditCardDetailResponse,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { Account } from '../../accounts/domain/account.model';
import { AccountRepository } from '../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../currencies/application/user-currency.service';
import { SystemAccountService } from '../../ledger/application/system-account.service';
import { isControlAccount } from '../../ledger/application/transaction-guards';
import { TransactionManager } from '../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../shared/domain/exceptions/domain.exception';
import { distributeInstallmentPrincipals } from '../domain/credit-card-calculator';
import { CreditCardRepository } from '../domain/repositories/credit-card.repository';
import { getOrCreateDefaultInterestExpenseAccount } from './credit-card-interest-account.helper';
import { buildCreditCardDetail } from './credit-card-mapper';

@Injectable()
export class CreateInstallmentPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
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

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }
        if (card.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'No se pueden registrar cuotas en una tarjeta archivada.',
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        resolvedRateToBase = rateToBase;

        const totalCapital = roundCreditCardMoney(parsed.totalCapital, decimals);
        const remainingCount = parsed.installmentsCount - parsed.startInstallmentNumber + 1;
        if (remainingCount < 1) {
          throw new DomainValidationException(
            'La cantidad de cuotas restantes debe ser al menos 1.',
          );
        }

        let categoryAccount: Pick<Account, 'id' | 'name'>;
        if (parsed.isPreexisting && !parsed.categoryAccountId) {
          categoryAccount = await this.systemAccountService.getOrCreateSystemAccount(
            userId,
            'CAPITAL',
          );
        } else {
          const found = await this.accountRepository.findById(parsed.categoryAccountId!, userId);
          if (!found) {
            throw new EntityNotFoundException('Categoría contable no encontrada');
          }
          if (found.status === 'INACTIVE') {
            throw new DomainValidationException(`La cuenta "${found.name}" está inactiva`);
          }
          if (found.isCashOrBank || isControlAccount(found)) {
            throw new DomainValidationException(
              `La cuenta "${found.name}" debe ser una categoría o cuenta no líquida.`,
            );
          }
          if (!parsed.isPreexisting && found.type !== 'EXPENSE' && found.type !== 'ASSET') {
            throw new DomainValidationException(
              `La cuenta "${found.name}" debe ser una categoría de Gasto o Activo.`,
            );
          }
          categoryAccount = found;
        }

        let interestExpenseAccountId: string | null = null;
        if (parsed.withInterest) {
          if (parsed.interestExpenseAccountId) {
            const intAcc = await this.accountRepository.findById(
              parsed.interestExpenseAccountId,
              userId,
            );
            if (
              !intAcc ||
              intAcc.status === 'INACTIVE' ||
              intAcc.type !== 'EXPENSE' ||
              intAcc.isCashOrBank ||
              isControlAccount(intAcc)
            ) {
              throw new DomainValidationException(
                'La cuenta de gasto de interés debe ser un gasto operable.',
              );
            }
            interestExpenseAccountId = intAcc.id!;
          } else {
            const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
            const defaultInt = await getOrCreateDefaultInterestExpenseAccount(
              this.accountRepository,
              userId,
              userBaseCurrency.id,
            );
            interestExpenseAccountId = defaultInt.id!;
          }
        }

        const principals = distributeInstallmentPrincipals(totalCapital, remainingCount, decimals);

        if (parsed.withInterest && parsed.interestInputMode === 'TOTAL_INSTALLMENT_AMOUNT') {
          if (parsed.totalInstallmentAmount === undefined) {
            throw new DomainValidationException('Debe indicar el monto de cada cuota.');
          }
          const avgPrincipal = totalCapital / remainingCount;
          if (parsed.totalInstallmentAmount + 0.0001 < avgPrincipal) {
            throw new DomainValidationException(
              'El monto de cuota con interés no puede ser menor al capital por cuota.',
            );
          }
        }

        const amountBase = roundCreditCardMoney(totalCapital * rateToBase, 4);
        const { transaction: purchaseTx } = await this.systemAccountService.postDoubleEntry(
          userId,
          {
            accountingDate: parsed.purchaseDate,
            description: parsed.isPreexisting
              ? `[Tarjeta] Cuotas vigentes · ${parsed.description.trim()}`
              : `[Tarjeta] Compra en ${parsed.installmentsCount} cuotas · ${parsed.description.trim()}`,
            debitAccountId: categoryAccount.id!,
            creditAccountId: card.liabilityAccountId,
            amountBase,
            originModule: 'CREDIT_CARD',
            originEntityId: card.id,
          },
        );

        const savedPlan = await this.creditCardRepository.saveInstallmentPlan({
          creditCardId: card.id,
          purchaseTransactionId: purchaseTx.id!,
          description: parsed.description.trim(),
          categoryAccountId: categoryAccount.id!,
          interestExpenseAccountId,
          purchaseDate: parsed.purchaseDate,
          totalCapital,
          startInstallmentNumber: parsed.startInstallmentNumber,
          installmentsCount: parsed.installmentsCount,
          withInterest: Boolean(parsed.withInterest),
          isPreexisting: Boolean(parsed.isPreexisting),
          status: 'ACTIVE',
          terminatedAtDate: null,
          terminatedStatementPeriod: null,
          acceleratedCapitalAmount: null,
          refundedBilledCapital: null,
          decayFeeTransactionId: null,
          refundTransactionId: null,
          terminationSnapshotJson: null,
        });

        const targetPeriods: string[] = [];
        const instRows = [];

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

          instRows.push({
            planId: savedPlan.id,
            installmentNumber: parsed.startInstallmentNumber + idx,
            targetStatementPeriod: targetPeriod,
            principalAmount,
            interestAmount,
            interestTransactionId: null,
            absorbedByCatchup: false,
            status: 'SCHEDULED' as const,
          });
        }

        await this.creditCardRepository.saveInstallments(instRows);

        // If any scheduled installment lands in an already-closed statement, mark needsReview = true
        if (targetPeriods.length > 0) {
          const affectedClosed = await this.creditCardRepository.findStatementsByPeriods(
            card.id,
            Array.from(new Set(targetPeriods)),
          );
          const toFlag = (affectedClosed || []).filter(
            (st) => st.closedAt !== null && !st.needsReview,
          );
          if (toFlag.length > 0) {
            for (const st of toFlag) {
              st.needsReview = true;
            }
            await this.creditCardRepository.saveStatements(toFlag);
          }
        }
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        buildCreditCardDetail(this.creditCardRepository, userId, cardId, {
          timezoneOffset,
          rateToBase: resolvedRateToBase,
          userCurrencyService: this.userCurrencyService,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
