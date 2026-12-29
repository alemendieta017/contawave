import { Injectable } from '@nestjs/common';
import {
  comparePeriods,
  CreditCardDetailResponse,
  DecayInstallmentPlanRequest,
  DecayInstallmentPlanRequestSchema,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
import { Account } from '../../../accounts/domain/models/account.model';
import { AccountRepository } from '../../../accounts/domain/repositories/account.repository';
import { UserCurrencyService } from '../../../currencies/application/services/user-currency.service';
import { SystemAccountService } from '../../../ledger/application/services/system-account.service';
import { isControlAccount } from '../../../ledger/application/helpers/transaction-guards.helper';
import { TransactionManager } from '../../../shared/application/ports/transaction-manager.port';
import {
  DomainValidationException,
  EntityNotFoundException,
} from '../../../shared/domain/exceptions/domain.exception';
import { resolveTodayIso } from '../../domain/calculators/credit-card-calculator';
import { CreditCardRepository } from '../../domain/repositories/credit-card.repository';
import { getOrCreateDefaultInterestExpenseAccount } from '../helpers/credit-card-interest-account.helper';
import { CreditCardReadService } from '../services/credit-card-read.service';
import { resolvePeriodForCardDate } from '../helpers/credit-card-statement-window.helper';

@Injectable()
export class DecayInstallmentPlanUseCase {
  constructor(
    private readonly txManager: TransactionManager,
    private readonly creditCardRepository: CreditCardRepository,
    private readonly accountRepository: AccountRepository,
    private readonly systemAccountService: SystemAccountService,
    private readonly userCurrencyService: UserCurrencyService,
    private readonly creditCardReadService: CreditCardReadService,
  ) {}

  async execute(
    userId: string,
    cardId: string,
    planId: string,
    dto: DecayInstallmentPlanRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = DecayInstallmentPlanRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);

    let targetPeriod = parsed.decayDate.substring(0, 7);
    let resolvedRateToBase = 1;

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }

        const plan = await this.creditCardRepository.findInstallmentPlan(planId, card.id);
        if (!plan) {
          throw new EntityNotFoundException('Plan de cuotas no encontrado');
        }
        if (plan.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'Solo se puede aplicar decaimiento a un plan activo.',
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        resolvedRateToBase = rateToBase;

        const statements = card.statements || [];
        targetPeriod = resolvePeriodForCardDate(card, parsed.decayDate, todayIso);

        const futureInstallments = (plan.installments || []).filter(
          (i) =>
            i.status === 'SCHEDULED' && comparePeriods(i.targetStatementPeriod, targetPeriod) > 0,
        );
        if (futureInstallments.length === 0) {
          throw new DomainValidationException(
            'No existen cuotas futuras posteriores al período seleccionado para acelerar.',
          );
        }

        const acceleratedCapital = roundCreditCardMoney(
          futureInstallments.reduce((sum, i) => sum + Number(i.principalAmount), 0),
          decimals,
        );

        plan.terminationSnapshotJson = {
          affectedInstallments: futureInstallments.map((i) => ({
            id: i.id,
            installmentNumber: i.installmentNumber,
            previousStatus: 'SCHEDULED' as const,
          })),
        };

        for (const inst of futureInstallments) {
          if (inst.interestTransactionId) {
            await this.systemAccountService.deleteTransactionWithBalances(
              userId,
              inst.interestTransactionId,
            );
            inst.interestTransactionId = null;
          }
          inst.status = 'ACCELERATED';
        }
        await this.creditCardRepository.saveInstallments(futureInstallments);

        let decayFeeTxId: string | null = null;
        const decayFee = roundCreditCardMoney(parsed.decayFee ?? 0, decimals);
        if (decayFee > 0) {
          const feeAccount = await this.resolveFeeAccount(userId, parsed.feeExpenseAccountId);
          const { transaction } = await this.systemAccountService.postDoubleEntry(userId, {
            accountingDate: parsed.decayDate,
            description: `[Tarjeta] Comisión decaimiento · ${plan.description}`,
            debitAccountId: feeAccount.id!,
            creditAccountId: card.liabilityAccountId,
            amountBase: roundCreditCardMoney(decayFee * rateToBase, 4),
            originModule: 'CREDIT_CARD',
            originEntityId: card.id,
          });
          decayFeeTxId = transaction.id!;
        }

        await this.creditCardRepository.saveInstallmentPlan({
          ...plan,
          status: 'DECAYED',
          terminatedAtDate: parsed.decayDate,
          terminatedStatementPeriod: targetPeriod,
          acceleratedCapitalAmount: acceleratedCapital,
          refundedBilledCapital: null,
          decayFeeTransactionId: decayFeeTxId,
          refundTransactionId: null,
        });

        await this.flagClosedAffectedStatements(statements, targetPeriod);
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        this.creditCardReadService.getCardDetail(userId, cardId, {
          requestedPeriod: targetPeriod,
          timezoneOffset,
          rateToBase: resolvedRateToBase,
        }),
      { isolation: 'SERIALIZABLE' },
    );
  }

  private async resolveFeeAccount(
    userId: string,
    feeExpenseAccountId?: string | null,
  ): Promise<Account> {
    if (feeExpenseAccountId) {
      const feeAccount = await this.accountRepository.findById(feeExpenseAccountId, userId);
      if (
        !feeAccount ||
        feeAccount.status !== 'ACTIVE' ||
        feeAccount.type !== 'EXPENSE' ||
        isControlAccount(feeAccount)
      ) {
        throw new DomainValidationException(
          'La categoría de comisión debe ser una cuenta de Gasto activa.',
        );
      }
      return feeAccount;
    }
    const userBaseCurrency = await this.userCurrencyService.getUserBaseCurrency(userId);
    return getOrCreateDefaultInterestExpenseAccount(
      this.accountRepository,
      userId,
      userBaseCurrency.id,
    );
  }

  private async flagClosedAffectedStatements(
    statements: NonNullable<Awaited<ReturnType<CreditCardRepository['findById']>>>['statements'],
    targetPeriod: string,
  ): Promise<void> {
    const closedAffected = (statements || []).filter(
      (st) =>
        st.closedAt !== null &&
        !st.needsReview &&
        comparePeriods(st.statementPeriod, targetPeriod) >= 0,
    );
    if (closedAffected.length > 0) {
      for (const st of closedAffected) {
        st.needsReview = true;
      }
      await this.creditCardRepository.saveStatements(closedAffected);
    }
  }
}
