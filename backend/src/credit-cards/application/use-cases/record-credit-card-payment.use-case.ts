import { Injectable } from '@nestjs/common';
import {
  CreditCardDetailResponse,
  RecordCreditCardPaymentRequest,
  RecordCreditCardPaymentRequestSchema,
  roundCreditCardMoney,
} from '@sistema-contable/shared';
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
import { CreditCardReadService } from '../services/credit-card-read.service';
import { markClosedStatementForReviewOnDate } from '../helpers/credit-card-statement-window.helper';

@Injectable()
export class RecordCreditCardPaymentUseCase {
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
    dto: RecordCreditCardPaymentRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = RecordCreditCardPaymentRequestSchema.parse(dto);
    const todayIso = resolveTodayIso(timezoneOffset);
    let resolvedRateToBase = 1;

    await this.txManager.runInTransaction(
      async () => {
        const card = await this.creditCardRepository.findById(cardId, userId);
        if (!card) {
          throw new EntityNotFoundException('Tarjeta de crédito no encontrada');
        }
        if (card.status !== 'ACTIVE') {
          throw new DomainValidationException(
            'No se pueden registrar pagos en una tarjeta archivada.',
          );
        }

        const cashAccount = await this.accountRepository.findById(parsed.cashAccountId, userId);
        if (!cashAccount || !cashAccount.id) {
          throw new EntityNotFoundException('Cuenta bancaria o de efectivo no encontrada');
        }
        if (cashAccount.status === 'INACTIVE') {
          throw new DomainValidationException(`La cuenta "${cashAccount.name}" está inactiva`);
        }
        if (!cashAccount.isCashOrBank || isControlAccount(cashAccount)) {
          throw new DomainValidationException(
            `La cuenta "${cashAccount.name}" debe ser una cuenta líquida (efectivo o banco).`,
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        resolvedRateToBase = rateToBase;
        const nativeAmount = roundCreditCardMoney(parsed.amount, decimals);
        const amountBase = roundCreditCardMoney(nativeAmount * rateToBase, 4);

        const description =
          parsed.description?.trim() || `Pago tarjeta ${card.name} (${cashAccount.name})`;

        await this.systemAccountService.postDoubleEntry(userId, {
          accountingDate: parsed.paidAt,
          description,
          debitAccountId: card.liabilityAccountId,
          creditAccountId: cashAccount.id,
          amountBase,
          originModule: 'MANUAL',
          originEntityId: null,
        });

        // If payment lands in an already-closed statement, mark needsReview = true
        await markClosedStatementForReviewOnDate(
          this.creditCardRepository,
          card,
          parsed.paidAt,
          todayIso,
        );
      },
      { isolation: 'SERIALIZABLE' },
    );

    return this.txManager.runInTransaction(
      async () =>
        this.creditCardReadService.getCardDetail(userId, cardId, {
          timezoneOffset,
          rateToBase: resolvedRateToBase,
        }),
      { isolation: 'READ COMMITTED' },
    );
  }
}
