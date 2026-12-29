import { Injectable } from '@nestjs/common';
import {
  CreditCardDetailResponse,
  RecordCreditCardRefundRequest,
  RecordCreditCardRefundRequestSchema,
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
export class RecordCreditCardRefundUseCase {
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
    dto: RecordCreditCardRefundRequest,
    timezoneOffset?: number,
  ): Promise<CreditCardDetailResponse> {
    const parsed = RecordCreditCardRefundRequestSchema.parse(dto);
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
            'No se pueden registrar reintegros en una tarjeta archivada.',
          );
        }

        const counterpart = await this.accountRepository.findById(
          parsed.counterpartAccountId,
          userId,
        );
        if (!counterpart || !counterpart.id) {
          throw new EntityNotFoundException('Cuenta contrapartida no encontrada');
        }
        if (counterpart.status === 'INACTIVE') {
          throw new DomainValidationException(`La cuenta "${counterpart.name}" está inactiva`);
        }
        if (
          counterpart.isCashOrBank ||
          isControlAccount(counterpart) ||
          (counterpart.type !== 'EXPENSE' && counterpart.type !== 'INCOME')
        ) {
          throw new DomainValidationException(
            `La cuenta "${counterpart.name}" debe ser una categoría de Gasto o Ingreso (sin movimiento de caja).`,
          );
        }

        const decimals = card.currency?.decimalPlaces ?? 0;
        const rateToBase = await this.userCurrencyService.getRateToBase(userId, card.currencyId);
        resolvedRateToBase = rateToBase;
        const nativeAmount = roundCreditCardMoney(parsed.amount, decimals);
        const amountBase = roundCreditCardMoney(nativeAmount * rateToBase, 4);

        await this.systemAccountService.postDoubleEntry(userId, {
          accountingDate: parsed.refundedAt,
          description: parsed.description.trim(),
          debitAccountId: card.liabilityAccountId,
          creditAccountId: counterpart.id,
          amountBase,
          originModule: 'MANUAL',
          originEntityId: null,
        });

        await markClosedStatementForReviewOnDate(
          this.creditCardRepository,
          card,
          parsed.refundedAt,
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
